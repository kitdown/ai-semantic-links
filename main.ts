import { Plugin, PluginSettingTab, Setting, TFile, Notice, ItemView, WorkspaceLeaf, requestUrl, App, setIcon, Modal } from 'obsidian';

// --- INTERFACES ---

interface SimilarNotesSettings {
    openAiApiKey: string;
    model: string; // Модель OpenAI для генерации тегов
    minSimilarity: number;
    maxResults: number;
    excludedFolders: string;
    viewMode: 'compact' | 'expanded'; // Компактный или разворачиваемый вид
    hasSeenIntro: boolean; // Показывали ли интро при первом запуске
}

const DEFAULT_SETTINGS: SimilarNotesSettings = {
    openAiApiKey: '',
    model: 'gpt-4o-mini', // Дешевая и быстрая модель по умолчанию
    minSimilarity: 20, // Оптимальное значение: 20% = хороший баланс между релевантностью и количеством результатов
    maxResults: 20,
    excludedFolders: 'Templates\nArchive\nScripts\nDaily\nSystem',
    viewMode: 'compact', // По умолчанию компактный
    hasSeenIntro: false
}

interface SemanticCache {
    [filename: string]: {
        concepts: string[]; // Храним семантические теги
        lastModified: number;
    }
}

interface SimilarNote {
    file: TFile;
    similarity: number; // 0-100%
    matchingTags: string[];
    strongestLink: string; // Самый "редкий" общий тег
}

const SIMILAR_NOTES_VIEW_TYPE = 'similar-notes-view';

// --- MAIN PLUGIN CLASS ---

export default class SimilarNotesPlugin extends Plugin {
    settings: SimilarNotesSettings;
    view: SimilarNotesView;
    private semanticCache: SemanticCache = {};
    private cacheFile = 'semantic-cache.json';
    
    private indexingQueue: string[] = [];
    private isIndexing = false;
    private statusBarItem: HTMLElement;
    private hasShownError = false; 
    private saveSettingsTimeout: NodeJS.Timeout | null = null;
    private indexingDebounceTimers: Map<string, NodeJS.Timeout> = new Map(); // Дебаунс для индексации
    private debugMode = false; // Режим отладки (можно включить через настройки)

    async onload() {
        await this.loadSettings();
        await this.loadCache();
        
        // Принудительная проверка и очистка старого формата (векторов) при каждом запуске
        const hasVectors = Object.values(this.semanticCache).some(
            (entry: any) => {
                if (!entry || typeof entry !== 'object') return false;
                return 'vector' in entry && Array.isArray(entry.vector);
            }
        );
        const hasTags = Object.values(this.semanticCache).some(
            (entry: any) => {
                if (!entry || typeof entry !== 'object') return false;
                return 'concepts' in entry && Array.isArray(entry.concepts);
            }
        );
        
        if (hasVectors && !hasTags) {
            this.semanticCache = {};
            await this.saveCache();
            new Notice('🔄 Обнаружен старый формат кэша (векторы). Кэш очищен. Начнется переиндексация с тегами.');
        } else if (hasVectors && hasTags) {
            // Смешанный формат - очищаем все и переиндексируем
            this.semanticCache = {};
            await this.saveCache();
            new Notice('🔄 Обнаружен смешанный формат кэша. Кэш очищен. Начнется переиндексация.');
        }

        this.statusBarItem = this.addStatusBarItem();
        this.updateStatusBar();
        this.addStyles();

        this.registerView(
            SIMILAR_NOTES_VIEW_TYPE,
            (leaf) => (this.view = new SimilarNotesView(leaf, this))
        );

        this.addCommand({
            id: 'open-similar-notes-view',
            name: 'Open similar notes panel',
            callback: () => this.activateView(),
        });
        
        this.addCommand({
            id: 'force-reindex',
            name: 'Reindex all (reset cache)',
            callback: () => this.forceReindex(),
        });

        this.addCommand({
            id: 'show-indexed-notes',
            name: 'Show indexed notes',
            callback: () => this.showIndexedNotes(),
        });

        this.addCommand({
            id: 'reindex-current-file',
            name: 'Reindex current note',
            callback: () => this.reindexCurrentFile(),
        });

        this.addRibbonIcon('search', 'AI Semantic Links', () => {
            this.activateView();
        });

        // Показываем интро при первом запуске и открываем панель
        this.app.workspace.onLayoutReady(async () => {
            // Ждем немного, чтобы убедиться что настройки загрузились
            await new Promise(resolve => setTimeout(resolve, 100));

            if (!this.settings.hasSeenIntro) {
                this.showIntroModal();
            }
            // Автоматически открываем панель при загрузке
            this.activateView();
        });

        this.addSettingTab(new SimilarNotesSettingTab(this.app, this));

        this.app.workspace.onLayoutReady(async () => {
            await this.startIndexingProcess();
        });

        // EVENTS
        this.registerEvent(this.app.workspace.on('file-open', async (file) => {
            if (file && this.view) {
                if (this.isExcluded(file)) {
                    this.view.displayEmpty('📁 Folder excluded');
                    return;
                }
                
                // Если тегов нет в кэше, генерируем быстро
                if (!this.semanticCache[file.basename]) {
                    this.view.displayLoading(file.basename);
                    const content = await this.app.vault.cachedRead(file);
                    const clean = this.cleanContent(content); 
                    
                    const concepts = await this.generateConceptsForBatch([{title: file.basename, content: clean}]);
                    const tags = concepts[file.basename] || [];
                    if (tags.length > 0) {
                        this.cacheConcepts(file, tags);
                        await this.saveCache();
                    }
                }
                
                this.updateSimilarNotes(file);
            }
        }));
        
        // Автоматическая индексация при изменении файла (с дебаунсом)
        this.registerEvent(this.app.vault.on('modify', (file) => {
            if (file instanceof TFile && file.extension === 'md' && !this.isExcluded(file)) {
                // Проверяем, изменился ли файл (по времени модификации)
                const cached = this.semanticCache[file.basename];
                if (!cached || cached.lastModified !== file.stat.mtime) {
                    // Дебаунс: ждем 15 секунд после последнего изменения
                    // Это предотвращает индексацию при каждом сохранении во время активного редактирования
                    const existingTimer = this.indexingDebounceTimers.get(file.path);
                    if (existingTimer) {
                        clearTimeout(existingTimer);
                    }
                    
                    const timer = setTimeout(() => {
                        this.indexingDebounceTimers.delete(file.path);
                        // Проверяем еще раз, что файл действительно изменился
                        const currentCached = this.semanticCache[file.basename];
                        const fileObj = this.app.vault.getAbstractFileByPath(file.path);
                        if (fileObj && fileObj instanceof TFile) {
                            if (!currentCached || currentCached.lastModified !== fileObj.stat.mtime) {
                                this.addToQueue(fileObj);
                            }
                        }
                    }, 15000); // 15 секунд паузы после последнего изменения
                    
                    this.indexingDebounceTimers.set(file.path, timer);
                }
            }
        }));

        // Автоматическая индексация при создании нового файла
        this.registerEvent(this.app.vault.on('create', (file) => {
            if (file instanceof TFile && file.extension === 'md' && !this.isExcluded(file)) {
                // Задержка 2 секунды, чтобы файл успел сохраниться
                setTimeout(() => {
                    if (!this.semanticCache[file.basename]) {
                        this.addToQueue(file);
                    }
                }, 2000);
            }
        }));
    }

    async onunload() {
        if (this.saveSettingsTimeout) clearTimeout(this.saveSettingsTimeout);
        // Очищаем все таймеры дебаунса
        this.indexingDebounceTimers.forEach(timer => clearTimeout(timer));
        this.indexingDebounceTimers.clear();
        await this.saveData(this.settings);
        await this.saveCache();
    }

    isExcluded(file: TFile): boolean {
        const excludedList = this.settings.excludedFolders.split('\n').map(s => s.trim()).filter(s => s.length > 0);
        return excludedList.some(folder => file.path.startsWith(folder));
    }

    // --- CLEANING & PREP ---

    cleanContent(content: string): string {
        // Удаляем Frontmatter (YAML)
        const contentWithoutYaml = content.replace(/^---[\s\S]*?---\n/, '');
        // Удаляем лишние пробелы и переносы
        const cleanText = contentWithoutYaml.replace(/\s+/g, ' ').trim();
        // Увеличено до 4000 символов для лучшего анализа содержания
        // Берем начало (где обычно основная мысль) и конец (где часто выводы)
        const start = cleanText.slice(0, 3000);
        const end = cleanText.length > 3000 ? cleanText.slice(-1000) : '';
        return end ? `${start} ... ${end}` : start;
    }

    addStyles() {
        const styleEl = document.createElement('style');
        styleEl.textContent = `
            .debug-tags { 
                padding: 10px; 
                margin-bottom: 15px; 
                background: var(--background-secondary-alt); 
                border-radius: 6px; 
                font-size: 0.85em; 
                color: var(--text-muted);
            }
            .debug-tags strong { color: var(--text-normal); }
            
            .similar-notes-list { margin-top: 15px; display: flex; flex-direction: column; gap: 10px; }
            .similar-note-item { 
                padding: 14px; 
                border-radius: 8px; 
                background-color: var(--background-secondary); 
                border: 1px solid var(--background-modifier-border); 
                cursor: pointer; 
                transition: all 0.2s; 
            }
            .similar-note-item:hover { 
                background-color: var(--background-modifier-hover); 
                border-color: var(--interactive-accent);
                transform: translateX(4px);
            }
            
            .note-header { 
                display: flex; 
                justify-content: space-between; 
                align-items: center; 
                margin-bottom: 8px; 
            }
            .internal-link { 
                color: var(--text-normal); 
                font-weight: 600; 
                font-size: 0.95em; 
            }
            
            .similarity-badge {
                padding: 2px 8px;
                border-radius: 12px;
                font-size: 0.75em;
                font-weight: 600;
                font-family: var(--font-monospace);
            }
            .similarity-badge.high { background: var(--color-green); color: white; }
            .similarity-badge.med { background: var(--interactive-accent); color: white; }
            .similarity-badge.low { background: var(--text-muted); color: var(--background-primary); }
            
            .strongest-link {
                display: flex;
                align-items: center;
                gap: 6px;
                margin-bottom: 6px;
                font-size: 0.85em;
                color: var(--text-accent);
                font-weight: 500;
            }
            
            .matching-tags {
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
                margin-top: 6px;
            }
            .match-tag {
                padding: 2px 6px;
                background: var(--background-modifier-border);
                border-radius: 4px;
                font-size: 0.75em;
                color: var(--text-muted);
            }
            .match-tag.strong {
                background: var(--interactive-accent);
                color: white;
            }
            
            .similar-notes-loading { 
                padding: 40px 20px; 
                text-align: center; 
                color: var(--text-muted); 
                display: flex; 
                flex-direction: column; 
                gap: 10px; 
                align-items: center;
            }
            
            /* Компактный режим */
            .similar-notes-list.compact-mode {
                gap: 4px;
            }
            .similar-note-item.compact-item {
                padding: 8px 12px;
                margin-bottom: 4px;
            }
            .similar-note-item.compact-item .note-header {
                margin-bottom: 0;
                cursor: pointer;
            }
            .similar-note-item.compact-item .note-header:hover {
                opacity: 0.8;
            }
            .similar-note-item.compact-item .note-details {
                margin-top: 6px;
                padding-top: 6px;
                border-top: 1px solid var(--background-modifier-border);
                cursor: pointer;
            }
            .similar-note-item.compact-item.expanded {
                background-color: var(--background-modifier-hover);
            }
            .similar-note-item.compact-item .internal-link {
                font-size: 0.9em;
            }
        `;
        document.head.appendChild(styleEl);
    }

    async activateView() {
        const { workspace } = this.app;
        let leaf = workspace.getLeavesOfType(SIMILAR_NOTES_VIEW_TYPE)[0];
        if (!leaf) {
            const rightLeaf = workspace.getRightLeaf(false);
            if (rightLeaf) {
                await rightLeaf.setViewState({ type: SIMILAR_NOTES_VIEW_TYPE, active: true });
                leaf = workspace.getLeavesOfType(SIMILAR_NOTES_VIEW_TYPE)[0];
            }
        }
        if (leaf) workspace.revealLeaf(leaf);
    }

    async updateSimilarNotes(activeFile: TFile) {
        if (!this.view) return;
        
        const cached = this.semanticCache[activeFile.basename];
        if (!cached || !cached.concepts || !Array.isArray(cached.concepts) || cached.concepts.length === 0) {
            if (this.debugMode) {
                console.log('[SimilarNotes] File not indexed:', activeFile.basename);
            }
            this.view.displayLoading(activeFile.basename);
            return;
        }

        const allFiles = this.app.vault.getMarkdownFiles();
        const allowedFiles = allFiles.filter(f => !this.isExcluded(f));
        
        // Проверяем, сколько файлов проиндексировано
        const indexedCount = allowedFiles.filter(f => 
            this.semanticCache[f.basename] && 
            this.semanticCache[f.basename].concepts && 
            Array.isArray(this.semanticCache[f.basename].concepts) &&
            this.semanticCache[f.basename].concepts.length > 0
        ).length;
        
        // Если проиндексировано мало файлов, показываем прогресс (но не блокируем если есть хотя бы 2 заметки)
        if (indexedCount < 2) {
            this.view.displayEmpty(`⚡ Indexing: ${indexedCount}/${allowedFiles.length} notes...`);
            return;
        }
        
        // Поиск по тегам
        const similarNotes = await this.findSimilarNotesWeighted(activeFile.basename, allowedFiles);
        
        if (similarNotes.length === 0) {
            this.view.displayEmpty(`No similar notes found (threshold: ${this.settings.minSimilarity}%). Try lowering the threshold in settings.`);
        } else {
            this.view.displayNotes(similarNotes, activeFile.basename, cached.concepts);
        }
    }

    // --- ОЧЕРЕДЬ И ПРОЦЕСС ---

    async startIndexingProcess() {
        const allFiles = this.app.vault.getMarkdownFiles();
        let added = 0;
        for (const file of allFiles) {
            if (this.isExcluded(file)) continue;
            const cached = this.semanticCache[file.basename];
            if (!cached || cached.lastModified !== file.stat.mtime) {
                if (!this.indexingQueue.includes(file.path)) {
                    this.indexingQueue.push(file.path);
                    added++;
                }
            }
        }
        if (added > 0) {
            new Notice(`🚀 Добавлено в очередь: ${added} заметок.`);
            await this.processQueue();
        }
        this.updateStatusBar();
    }

    async forceReindex() {
        this.indexingQueue = []; 
        this.semanticCache = {};
        this.hasShownError = false;
        await this.saveCache();
        new Notice("🗑️ Кэш очищен. Начинаем полную переиндексацию...");
        this.startIndexingProcess();
    }

    async addToQueue(file: TFile) {
        if (this.isExcluded(file)) return;
        
        // Проверяем, нужно ли индексировать (нет в кэше или изменился)
        const cached = this.semanticCache[file.basename];
        const needsIndexing = !cached || cached.lastModified !== file.stat.mtime;
        
        if (needsIndexing && !this.indexingQueue.includes(file.path)) {
            this.indexingQueue.push(file.path);
            this.updateStatusBar();
            
            // Запускаем обработку очереди (не блокируем UI)
            this.processQueue().catch(err => console.error('Queue processing error:', err));
        }
    }

    async processQueue() {
        if (this.isIndexing || this.indexingQueue.length === 0) return;
        if (!this.settings.openAiApiKey || this.settings.openAiApiKey.trim() === '') {
            this.updateStatusBar("No API Key");
            if (!this.hasShownError) {
                new Notice("⚠️ OpenAI API ключ не установлен! Установите его в настройках плагина.");
                this.hasShownError = true;
            }
            return;
        }
        this.isIndexing = true;
        
        const BATCH_SIZE = 40; 

        while (this.indexingQueue.length > 0) {
            const batchPaths = this.indexingQueue.slice(0, BATCH_SIZE);
            const batchData: {title: string, content: string}[] = [];
            
            for (const path of batchPaths) {
                const file = this.app.vault.getAbstractFileByPath(path);
                if (file && file instanceof TFile) {
                    try {
                        const fileContent = await this.app.vault.cachedRead(file);
                        const clean = this.cleanContent(fileContent);
                        batchData.push({ title: file.basename, content: clean });
                    } catch (e) { console.error(e); }
                }
            }

            if (batchData.length > 0) {
                const results = await this.generateConceptsForBatch(batchData);
                if (Object.keys(results).length > 0) {
                     for (const item of batchData) {
                        const concepts = results[item.title] || []; 
                            const realFile = this.app.vault.getMarkdownFiles().find(f => f.basename === item.title);
                        if (realFile && concepts.length > 0) this.cacheConcepts(realFile, concepts);
                    }
                }
            }

            this.indexingQueue.splice(0, BATCH_SIZE);
            this.updateStatusBar();
            await this.saveCache();
            await new Promise(r => setTimeout(r, 1000)); 
        }
        this.isIndexing = false;
        await this.saveCache();
        new Notice('✅ Indexing completed!');
        this.updateStatusBar();
    }

    updateStatusBar(error: string | null = null) {
        if (error) {
            this.statusBarItem.setText(`❌ Error: ${error}`);
            this.statusBarItem.style.color = 'var(--text-error)';
            return;
        }

        const allFiles = this.app.vault.getMarkdownFiles().length;
        const cachedCount = Object.keys(this.semanticCache).length;
        const queueCount = this.indexingQueue.length;

        if (queueCount > 0) {
            const progress = Math.round((cachedCount / allFiles) * 100) || 0;
            this.statusBarItem.setText(`🔄 Indexing: ${cachedCount}/${allFiles} (${progress}%)`);
            this.statusBarItem.style.color = 'var(--text-accent)';
        } else {
            this.statusBarItem.setText(`✅ AI Ready (${cachedCount} notes)`);
            this.statusBarItem.style.color = 'var(--text-muted)';
        }
    }

    // --- OPENAI CONCEPTS GENERATION ---

    // Helper: Получаем ТОП популярных тегов для "памяти" AI
    getMostFrequentTags(limit: number = 150): string {
        const tagCounts: { [tag: string]: number } = {};
        Object.values(this.semanticCache).forEach(data => {
            if (data.concepts) {
                data.concepts.forEach(tag => {
                    tagCounts[tag] = (tagCounts[tag] || 0) + 1;
                });
            }
        });
        return Object.entries(tagCounts)
            .sort((a, b) => b[1] - a[1])
            .map(entry => entry[0])
            .slice(0, limit)
            .join(', ');
    }

    async generateConceptsForBatch(notes: {title: string, content: string}[]): Promise<{[key: string]: string[]}> {
        if (!this.settings.openAiApiKey) return {};
        const validNotes = notes.filter(n => n.title.length > 1);
        if (validNotes.length === 0) return {};

        try {
            // Внедряем "память" о существующих тегах для консистентности
            const existingTags = this.getMostFrequentTags(100);

            const systemPrompt = `
            You are an expert semantic taxonomist analyzing notes for deep conceptual understanding.
            
            TASK: Analyze the FULL CONTENT (title + body text) and assign 10-15 high-value semantic tags that capture:
            - Core concepts and themes
            - Key entities (people, places, ideas)
            - Abstract concepts and mental models
            - Practical domains and applications
            - Emotional and psychological aspects (if present)
            
            ANALYSIS APPROACH:
            1. Read the ENTIRE content, not just the title
            2. Identify the main themes and sub-themes
            3. Extract specific concepts, not generic categories
            4. Look for recurring ideas and connections
            5. Consider both explicit and implicit meanings
            
            STRICT RULES:
            1. LANGUAGE: **ENGLISH ONLY**. Never use Russian or other languages.
            2. FORMAT: **kebab-case** (lowercase, hyphens). Examples: "decision-making", "self-awareness", "cognitive-bias"
            3. GRAMMAR: **SINGULAR NOUNS ONLY** (except compound concepts).
               - ✅ "psychology", "business-strategy", "habit-formation", "decision-making"
               - ❌ "psychologies", "businesses", "habits", "running", "decisions"
            4. CONSISTENCY: Prefer using tags from this existing database if they fit: [${existingTags}]
            5. SPECIFICITY: 
               - Avoid generic tags: "note", "page", "text", "content", "writing"
               - Prefer specific: "psychology" > "science", "business-strategy" > "business"
               - Extract concrete concepts: "stoicism", "productivity", "mindfulness"
            6. DEPTH: Include both broad categories AND specific sub-concepts
               - Broad: "psychology", "philosophy", "business"
               - Specific: "cognitive-dissonance", "epicureanism", "lean-startup"
            
            OUTPUT: JSON object where keys are Note Titles and values are arrays of 10-15 semantic tags.
            `;

            const requestBody = {
                model: this.settings.model || "gpt-4o-mini",
                messages: [
                    { role: "system", content: systemPrompt },
                    { role: "user", content: `Analyze these notes deeply. For each note, read the FULL CONTENT (title + body) and extract 10-15 semantic tags that capture the core concepts, themes, and ideas:\n${JSON.stringify(validNotes, null, 2)}` }
                ],
                response_format: { type: "json_object" },
                temperature: 0.2 // Немного увеличили для более творческого анализа
            };

            const response = await requestUrl({
                url: 'https://api.openai.com/v1/chat/completions',
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${this.settings.openAiApiKey}`
                },
                body: JSON.stringify(requestBody)
            });

            if (this.hasShownError) {
                this.hasShownError = false;
                this.updateStatusBar(); 
            }

            const data = response.json;
            if (data.choices && data.choices[0] && data.choices[0].message.content) {
                const result = JSON.parse(data.choices[0].message.content);
                // Пост-обработка: еще раз приводим к нижнему регистру на всякий случай
                const cleanResult: {[key: string]: string[]} = {};
                
                // Blacklist для мусора
                const BLACKLIST = ['note', 'page', 'undefined', 'null', 'obsidian', 'markdown'];

                for (const [key, tags] of Object.entries(result)) {
                    if (Array.isArray(tags)) {
                        cleanResult[key] = tags
                            .map((t: string) => String(t).toLowerCase().trim())
                            .filter((t: string) => !BLACKLIST.includes(t) && t.length > 2);
                    }
                }
                return cleanResult;
            }
            return {};
        } catch (error: any) { 
            console.error("OpenAI API Error:", error);
            this.updateStatusBar("API Error");
            if (!this.hasShownError) {
                new Notice(`❌ Ошибка OpenAI: ${error?.status || 'Unknown'}`);
                this.hasShownError = true;
            }
            return {}; 
        }
    }

    // --- WEIGHTED JACCARD SEARCH ALGORITHM ---

    // Проверка семантической близости названий (для случаев типа "Нарциссизм" и "Мы все нарциссы...")
    calculateTitleSimilarity(title1: string, title2: string): number {
        const normalize = (s: string) => s.toLowerCase()
            .replace(/[^\w\s]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        
        const words1 = new Set(normalize(title1).split(' ').filter(w => w.length > 2));
        const words2 = new Set(normalize(title2).split(' ').filter(w => w.length > 2));
        
        if (words1.size === 0 || words2.size === 0) return 0;
        
        // Находим общие слова
        const intersection = new Set([...words1].filter(w => words2.has(w)));
        const union = new Set([...words1, ...words2]);
        
        // Jaccard для слов
        const wordJaccard = intersection.size / union.size;
        
        // Проверка на подстроки (для случаев "нарцисс" в "нарциссизм")
        let substringBonus = 0;
        const title1Norm = normalize(title1);
        const title2Norm = normalize(title2);
        
        // Проверяем, содержит ли одно название ключевые слова другого
        for (const word of words1) {
            if (word.length > 4 && title2Norm.includes(word)) {
                substringBonus += 0.3;
            }
        }
        for (const word of words2) {
            if (word.length > 4 && title1Norm.includes(word)) {
                substringBonus += 0.3;
            }
        }
        
        return Math.min(1, wordJaccard * 0.7 + substringBonus);
    }

    async findSimilarNotesWeighted(currentTitle: string, allFiles: TFile[]): Promise<SimilarNote[]> {
        const cachedCurrent = this.semanticCache[currentTitle];
        if (!cachedCurrent || !cachedCurrent.concepts) {
            if (this.debugMode) {
                console.log('[SimilarNotes] No cache for:', currentTitle);
            }
            return [];
        }
        const currentTags = new Set(cachedCurrent.concepts);
        if (currentTags.size === 0) {
            if (this.debugMode) {
                console.log('[SimilarNotes] No tags for:', currentTitle);
            }
            return [];
        }
        
        if (this.debugMode) {
            console.log('[SimilarNotes] Searching with tags:', Array.from(currentTags).slice(0, 5));
        }

        // 1. Считаем глобальную частоту тегов (IDF - Inverse Document Frequency)
        const tagCounts: {[key: string]: number} = {};
        let totalDocs = 0;
        
        for (const key in this.semanticCache) {
            totalDocs++;
            const tags = this.semanticCache[key].concepts;
            if (tags) {
                for (const tag of tags) {
                    tagCounts[tag] = (tagCounts[tag] || 0) + 1;
                }
            }
        }

        const results: SimilarNote[] = [];
        
        // 2. Сравниваем текущую заметку с каждой другой
        for (const file of allFiles) {
            if (file.basename === currentTitle) continue;
            
            // Проверяем семантическую близость названий ДО проверки тегов
            // Это поможет найти заметки с похожими названиями, даже если теги не совпадают
            const titleSimilarity = this.calculateTitleSimilarity(currentTitle, file.basename);
            
            const cachedTarget = this.semanticCache[file.basename];
            // Если заметка не проиндексирована, но названия очень похожи - все равно проверяем
            if (!cachedTarget || !cachedTarget.concepts) {
                if (titleSimilarity > 0.6) {
                    // Названия очень похожи - добавляем с бонусом
                    const bonusPercentage = Math.round(titleSimilarity * 50); // До 50% за очень похожие названия
                    if (bonusPercentage >= this.settings.minSimilarity) {
                        results.push({
                            file,
                            similarity: bonusPercentage,
                            matchingTags: ['title-match'],
                            strongestLink: 'title-similarity'
                        });
                    }
                }
                continue;
            }

            const targetTags = new Set(cachedTarget.concepts);
            
            // Находим пересечение (общие теги)
            const intersection: string[] = [];
            let intersectionWeight = 0;
            
            // Находим объединение (все уникальные теги двух заметок)
            const unionTags = new Set([...currentTags, ...targetTags]);
            let unionWeight = 0;

            // Самый "сильный" тег связи (самый редкий)
            let strongestLinkTag = '';
            let maxTagWeight = 0;

            // Расчет веса объединения
            for (const tag of unionTags) {
                // IDF Weight: Log(Total / Frequency). 
                const freq = tagCounts[tag] || 1;
                const weight = Math.log10(totalDocs / freq) + 1; 
                
                unionWeight += weight;

                if (currentTags.has(tag) && targetTags.has(tag)) {
                    intersection.push(tag);
                    intersectionWeight += weight;

                    // Запоминаем самый редкий общий тег
                    if (weight > maxTagWeight) {
                        maxTagWeight = weight;
                        strongestLinkTag = tag;
                    }
                }
            }

            // Weighted Jaccard Index по тегам
            const tagJaccardScore = unionWeight > 0 ? intersectionWeight / unionWeight : 0;
            let tagPercentage = Math.round(tagJaccardScore * 100);
            
            // Бонус за семантическую близость названий (titleSimilarity уже вычислен выше)
            let titleBonus = 0;
            
            if (titleSimilarity > 0.3) {
                // Если названия семантически близки, добавляем бонус
                // Максимальный бонус +30% для очень похожих названий
                titleBonus = Math.round(titleSimilarity * 30);
                
                // Если есть хотя бы частичное совпадение в названиях, гарантируем минимум 15%
                if (titleSimilarity > 0.5 && tagPercentage < 15) {
                    tagPercentage = 15;
                }
            }
            
            const finalPercentage = Math.min(100, tagPercentage + titleBonus);

            // Отладка первых нескольких результатов (только в debug режиме)
            if (this.debugMode && results.length < 3) {
                console.log(`[SimilarNotes] ${file.basename}: tagScore=${tagJaccardScore.toFixed(3)}, tag%=${tagPercentage}%, titleBonus=${titleBonus}%, final=${finalPercentage}%, tags=${intersection.length}`);
            }

            // Если есть общие теги ИЛИ названия семантически близки
            if (intersection.length > 0 || titleSimilarity > 0.5) {
                if (finalPercentage >= this.settings.minSimilarity) {
                results.push({ 
                    file, 
                        similarity: finalPercentage,
                        matchingTags: intersection.length > 0 ? intersection : ['title-match'], // Если только по названию, добавляем специальный тег
                        strongestLink: strongestLinkTag || (titleSimilarity > 0.5 ? 'title-similarity' : '')
                });
                }
            }
        }

        if (this.debugMode) {
            console.log('[SimilarNotes] Total results:', results.length, 'minSimilarity:', this.settings.minSimilarity);
        }
        return results.sort((a, b) => b.similarity - a.similarity).slice(0, this.settings.maxResults);
    }

    cacheConcepts(file: TFile, concepts: string[]) {
        this.semanticCache[file.basename] = { concepts, lastModified: file.stat.mtime };
    }
    
    async loadSettings() {
        const savedData = await this.loadData();
        // Если сохраненных данных нет вообще (первая установка), используем дефолты
        // И НЕ перезаписываем hasSeenIntro если оно уже false
        this.settings = Object.assign({}, DEFAULT_SETTINGS, savedData);
    }
    
    async saveSettings() { 
        if (this.saveSettingsTimeout) clearTimeout(this.saveSettingsTimeout);
        return new Promise<void>((resolve) => {
            this.saveSettingsTimeout = setTimeout(async () => {
                await this.saveData(this.settings);
                resolve();
            }, 300);
        });
    }

    async loadCache() { 
        try { 
            const path = `${this.app.vault.configDir}/plugins/${this.manifest.id}/${this.cacheFile}`; 
            if (await this.app.vault.adapter.exists(path)) {
                const rawData = await this.app.vault.adapter.read(path);
                const parsed = JSON.parse(rawData);
                
                // Проверяем формат данных - если это старый формат с векторами, очищаем
                let hasVectors = false;
                let hasTags = false;
                
                for (const [key, value] of Object.entries(parsed)) {
                    if (value && typeof value === 'object') {
                        const entry = value as any;
                        // Старый формат с vector (векторами)
                        if ('vector' in entry && Array.isArray(entry.vector)) {
                            hasVectors = true;
                        }
                        // Новый формат с concepts (тегами)
                        if ('concepts' in entry && Array.isArray(entry.concepts)) {
                            hasTags = true;
                        }
                    }
                }
                
                // Если найден старый формат (векторы), очищаем кэш и уведомляем
                if (hasVectors && !hasTags) {
                    this.semanticCache = {};
                    await this.saveCache();
                    new Notice('🔄 Обнаружен старый формат кэша (векторы). Кэш очищен. Начнется переиндексация с тегами.');
                    return;
                }
                
                // Валидация формата тегов: проверяем, что теги имеют правильный формат
                const validatedCache: SemanticCache = {};
                for (const [key, value] of Object.entries(parsed)) {
                    if (value && typeof value === 'object') {
                        const entry = value as any;
                        if ('concepts' in entry && Array.isArray(entry.concepts)) {
                            // Проверяем, что теги - это массив строк
                            const concepts = entry.concepts as any[];
                            if (concepts.length > 0 && concepts.every((c: any) => typeof c === 'string' && c.length > 0)) {
                                validatedCache[key] = {
                                    concepts: concepts,
                                    lastModified: entry.lastModified || 0
                                };
                            }
                        }
                    }
                }
                this.semanticCache = validatedCache;
            }
        } catch (e) { 
            console.error('Ошибка загрузки кэша тегов:', e);
            this.semanticCache = {}; 
        } 
    }
    async saveCache() { try { const dir = `${this.app.vault.configDir}/plugins/${this.manifest.id}`; if (!(await this.app.vault.adapter.exists(dir))) await this.app.vault.adapter.mkdir(dir); await this.app.vault.adapter.write(`${dir}/${this.cacheFile}`, JSON.stringify(this.semanticCache)); } catch (e) { console.error(e); } }
    
    getCacheStats() {
        const total = this.app.vault.getMarkdownFiles().length;
        const cached = Object.keys(this.semanticCache).length;
        return { total, cached };
    }

    getIndexedNotes(): Array<{filename: string, tags: string[], lastModified: number}> {
        const result: Array<{filename: string, tags: string[], lastModified: number}> = [];
        for (const [filename, data] of Object.entries(this.semanticCache)) {
            if (data.concepts && Array.isArray(data.concepts) && data.concepts.length > 0) {
                result.push({
                    filename,
                    tags: data.concepts,
                    lastModified: data.lastModified || 0
                });
            }
        }
        return result.sort((a, b) => a.filename.localeCompare(b.filename));
    }

    showIndexedNotes() {
        const indexedNotes = this.getIndexedNotes();
        const modal = new IndexedNotesModal(this.app, indexedNotes, this);
        modal.open();
    }

    async reindexCurrentFile() {
        const activeFile = this.app.workspace.getActiveFile();
        
        if (!activeFile) {
            new Notice('❌ No note is open');
            return;
        }

        if (!(activeFile instanceof TFile) || activeFile.extension !== 'md') {
            new Notice('❌ Open a markdown file to reindex');
            return;
        }

        if (this.isExcluded(activeFile)) {
            new Notice('❌ This folder is excluded from indexing');
            return;
        }

        if (!this.settings.openAiApiKey || this.settings.openAiApiKey.trim() === '') {
            new Notice('⚠️ OpenAI API key is not set! Set it in plugin settings.');
            return;
        }

        // Показываем уведомление о начале
        const notice = new Notice('🔄 Reindexing note...', 0);
        
        try {
            // Читаем содержимое
            const fileContent = await this.app.vault.cachedRead(activeFile);
            const clean = this.cleanContent(fileContent);
            
            // Генерируем новые теги
            const concepts = await this.generateConceptsForBatch([{title: activeFile.basename, content: clean}]);
            const tags = concepts[activeFile.basename] || [];
            
            if (tags.length > 0) {
                // Обновляем кэш
                this.cacheConcepts(activeFile, tags);
                await this.saveCache();
                
                // Обновляем отображение похожих заметок
                if (this.view) {
                    await this.updateSimilarNotes(activeFile);
                }
                
                notice.hide();
                new Notice(`✅ Note reindexed! Found ${tags.length} tags.`, 3000);
            } else {
                notice.hide();
                new Notice('⚠️ Failed to generate tags. Check API key and note content.', 4000);
            }
        } catch (error: any) {
            notice.hide();
            console.error('Reindexing error:', error);
            new Notice(`❌ Reindexing error: ${error?.message || 'Unknown error'}`, 5000);
        }
    }

    showIntroModal() {
        const modal = new IntroModal(this.app, this);
        modal.open();
    }
}

// --- VIEW ---

class SimilarNotesView extends ItemView {
    plugin: SimilarNotesPlugin;
    private notesContentEl: HTMLElement;
    constructor(leaf: WorkspaceLeaf, plugin: SimilarNotesPlugin) { super(leaf); this.plugin = plugin; }
    getViewType() { return SIMILAR_NOTES_VIEW_TYPE; }
    getDisplayText() { return 'AI Semantic Links'; }
    getIcon() { return 'search'; }

    async onOpen() {
        const container = this.containerEl.children[1];
        container.empty();
        const modelName = this.plugin.settings.model || 'gpt-4o-mini';
        container.createEl('h4', { text: `AI Semantic Links (${modelName})` });
        this.notesContentEl = container.createEl('div');
    }

    displayLoading(title: string) { 
        this.notesContentEl.empty(); 
        const wrapper = this.notesContentEl.createEl('div', { cls: 'similar-notes-loading' });
        setIcon(wrapper.createEl('div'), "loader");
        wrapper.createEl('span', { text: `Analyzing "${title}"...` });
    }
    
    displayEmpty(msg: string) { 
        this.notesContentEl.empty(); 
        this.notesContentEl.createEl('div', { cls: 'similar-notes-loading', text: msg }); 
    }

    displayNotes(notes: SimilarNote[], currentTitle: string, currentTags: string[]) {
        this.notesContentEl.empty();
        
        const viewMode = this.plugin.settings.viewMode || 'compact';
        const isCompact = viewMode === 'compact';
        
        // Показываем текущие теги заметки (только в развернутом режиме)
        if (!isCompact && currentTags.length > 0) {
            const debugDiv = this.notesContentEl.createEl('div', { cls: 'debug-tags' });
            debugDiv.createEl('strong', { text: 'Themes (Top 15): ' });
            debugDiv.createEl('span', { text: currentTags.slice(0, 15).join(', ') });
        }
        
        const list = this.notesContentEl.createEl('div', { cls: 'similar-notes-list' });
        if (isCompact) {
            list.addClass('compact-mode');
        }
        
        notes.forEach(note => {
            const item = list.createEl('div', { cls: 'similar-note-item' });
            if (isCompact) {
                item.addClass('compact-item');
            }
            
            // Header: Title + %
            const header = item.createEl('div', { cls: 'note-header' });
            const titleSpan = header.createEl('span', { cls: 'internal-link', text: note.file.basename });
            
            const badgeClass = note.similarity > 70 ? 'high' : (note.similarity > 40 ? 'med' : 'low');
            header.createEl('span', { cls: `similarity-badge ${badgeClass}`, text: `${note.similarity}%` });

            // Body: Детали (скрыты в компактном режиме, разворачиваются по клику)
            const detailsDiv = item.createEl('div', { cls: 'note-details' });
            if (isCompact) {
                detailsDiv.style.display = 'none';
            }

            // Strongest Link
            if (note.strongestLink) {
                const linkDiv = detailsDiv.createEl('div', { cls: 'strongest-link' });
                setIcon(linkDiv, "link");
                linkDiv.createSpan({ text: note.strongestLink });
            }

            // Other matching tags
            if (note.matchingTags && note.matchingTags.length > 0) {
                const tagsContainer = detailsDiv.createEl('div', { cls: 'matching-tags' });
                const otherTags = note.matchingTags.filter(t => t !== note.strongestLink).slice(0, 5);
                otherTags.forEach(tag => {
                    const tagEl = tagsContainer.createEl('span', { cls: 'match-tag', text: tag });
                    if (tag === note.strongestLink) tagEl.addClass('strong');
                });
                if (note.matchingTags.length > 6) {
                    tagsContainer.createEl('span', { text: `+${note.matchingTags.length - 6}`, cls: 'match-tag' });
                }
            }

            // Обработка кликов
            if (isCompact) {
                // В компактном режиме: клик на заголовок разворачивает, при раскрытии клик открывает заметку
                let isExpanded = false;
                
                header.onclick = (e) => {
                    e.stopPropagation();
                    if (isExpanded) {
                        // Если уже раскрыто, открываем заметку
                        this.app.workspace.openLinkText(note.file.path, '', false);
                    } else {
                        // Если свернуто, раскрываем
                        isExpanded = true;
                        detailsDiv.style.display = 'block';
                        item.addClass('expanded');
                    }
                };
                
                // Двойной клик на заголовок всегда открывает заметку
                titleSpan.ondblclick = (e) => {
                    e.stopPropagation();
                    this.app.workspace.openLinkText(note.file.path, '', false);
                };
                
                // Когда элемент раскрыт, клик на детали открывает заметку
                detailsDiv.onclick = (e) => {
                    e.stopPropagation();
                    this.app.workspace.openLinkText(note.file.path, '', false);
                };
            } else {
                // В развернутом режиме: клик в любом месте открывает заметку
            item.onclick = () => this.app.workspace.openLinkText(note.file.path, '', false);
                // Также делаем заголовок кликабельным
                titleSpan.onclick = (e) => {
                    e.stopPropagation();
                    this.app.workspace.openLinkText(note.file.path, '', false);
                };
            }
        });
    }
}

class SimilarNotesSettingTab extends PluginSettingTab {
    plugin: SimilarNotesPlugin;
    constructor(app: App, plugin: SimilarNotesPlugin) { super(app, plugin); this.plugin = plugin; }
    
    getSimilarityDescription(value: number): string {
        if (value >= 60) {
            return `Very strict (${value}%): Shows only very similar notes. Few results, but all relevant.`;
        } else if (value >= 40) {
            return `Strict (${value}%): Shows notes with good similarity. Balance of quality and quantity.`;
        } else if (value >= 20) {
            return `Recommended (${value}%): Optimal balance. Shows relevant notes without noise.`;
        } else if (value >= 10) {
            return `Soft (${value}%): Shows more notes, including weak connections. May be noisy.`;
        } else {
            return `Very soft (${value}%): Shows all possible connections. Many results, but much noise.`;
        }
    }
    
    display(): void {
        const { containerEl } = this; 
        containerEl.empty();
        containerEl.createEl('h2', { text: 'AI Semantic Links Settings' });
        
        const stats = this.plugin.getCacheStats();
        new Setting(containerEl)
            .setName('Cache Status')
            .setDesc(`Indexed: ${stats.cached} of ${stats.total}`)
            .addButton(button => button
                .setButtonText('📋 Show List')
                .onClick(() => {
                    this.plugin.showIndexedNotes();
                }))
            .addButton(button => button
                .setButtonText('♻️ Full Reindex')
                .setWarning()
                .onClick(async () => {
                    if (window.confirm('This will delete the old cache. Continue?')) {
                        await this.plugin.forceReindex();
                        this.display(); 
                    }
                }));

        // Информационная секция
        containerEl.createEl('h3', { text: '🔑 API Settings' });

        new Setting(containerEl)
            .setName('OpenAI API Key')
            .setDesc('Your OpenAI API key. Get it at platform.openai.com/api-keys. The key is stored locally and not shared with third parties.')
            .addText(text => {
                text.setValue(this.plugin.settings.openAiApiKey || '')
                    .setPlaceholder('sk-...')
                    .inputEl.type = 'password';
                text.onChange(async (v) => { 
                        this.plugin.settings.openAiApiKey = v; 
                        await this.plugin.saveSettings();
                    });
            });
        
        new Setting(containerEl)
            .setName('OpenAI Model')
            .setDesc('Select model for tag generation. GPT-4o-mini - cheap and fast (recommended). GPT-4o - higher quality, more expensive. Works only with OpenAI models.')
            .addDropdown(dropdown => {
                dropdown
                    .addOption('gpt-4o-mini', 'GPT-4o-mini (recommended) - cheap and fast')
                    .addOption('gpt-4o', 'GPT-4o - high quality, more expensive')
                    .addOption('gpt-4-turbo', 'GPT-4 Turbo - balance of quality and speed')
                    .addOption('gpt-3.5-turbo', 'GPT-3.5 Turbo - cheapest')
                    .setValue(this.plugin.settings.model || 'gpt-4o-mini')
                    .onChange(async (value: string) => {
                        this.plugin.settings.model = value;
                        await this.plugin.saveSettings();
                    });
            });
        
        containerEl.createEl('h3', { text: '⚙️ Search Parameters' });
        
        new Setting(containerEl)
            .setName('Similarity Threshold')
            .setDesc(this.getSimilarityDescription(this.plugin.settings.minSimilarity))
            .addSlider(slider => {
                slider.setLimits(0, 100, 5)
                    .setValue(this.plugin.settings.minSimilarity)
                    .onChange(async (v) => { 
                        this.plugin.settings.minSimilarity = v; 
                        await this.plugin.saveSettings();
                        // Обновляем описание
                        const settingItem = slider.sliderEl.closest('.setting-item');
                        if (settingItem) {
                            const descEl = settingItem.querySelector('.setting-item-description');
                            if (descEl) {
                                descEl.textContent = this.getSimilarityDescription(v);
                            }
                        }
                        // Обновляем результаты если открыта заметка
                        const activeFile = this.app.workspace.getActiveFile();
                        if (activeFile) {
                            this.plugin.updateSimilarNotes(activeFile);
                        }
                    });
            });
        
        new Setting(containerEl)
            .setName('Max Results')
            .setDesc('Maximum number of similar notes to display. Recommended 20-30 for optimal performance.')
            .addSlider(slider => {
                slider.setLimits(5, 50, 5)
                    .setValue(this.plugin.settings.maxResults)
                    .onChange(async (v) => {
                        this.plugin.settings.maxResults = v;
                        await this.plugin.saveSettings();
                        const activeFile = this.app.workspace.getActiveFile();
                        if (activeFile) {
                            this.plugin.updateSimilarNotes(activeFile);
                        }
                    });
            });
        
        containerEl.createEl('h3', { text: '📁 Exclusions' });
        
        new Setting(containerEl)
            .setName('Excluded Folders')
            .setDesc('One folder per line. Settings are saved automatically when changed.')
            .addTextArea(text => {
                text.setValue(this.plugin.settings.excludedFolders || '')
                    .onChange(async (v) => { 
                        this.plugin.settings.excludedFolders = v; 
                        await this.plugin.saveSettings();
                    });
            });

        containerEl.createEl('h3', { text: '🎨 Display Settings' });

        new Setting(containerEl)
            .setName('Display Mode')
            .setDesc('Compact: only title and percentage (click to expand). Expanded: all details visible immediately.')
            .addDropdown(dropdown => {
                dropdown
                    .addOption('compact', '📦 Compact')
                    .addOption('expanded', '📄 Expanded')
                    .setValue(this.plugin.settings.viewMode || 'compact')
                    .onChange(async (value: 'compact' | 'expanded') => {
                        this.plugin.settings.viewMode = value;
                        await this.plugin.saveSettings();
                        // Обновляем вид если открыт
                        const activeFile = this.app.workspace.getActiveFile();
                        if (activeFile) {
                            this.plugin.updateSimilarNotes(activeFile);
                        }
                    });
            });
    }
}

// --- INTRO MODAL ---

class IntroModal extends Modal {
    plugin: SimilarNotesPlugin;

    constructor(app: App, plugin: SimilarNotesPlugin) {
        super(app);
        this.plugin = plugin;
    }

    async onClose() {
        // Сохраняем флаг при закрытии модального окна (даже если закрыли крестиком)
        if (!this.plugin.settings.hasSeenIntro) {
            this.plugin.settings.hasSeenIntro = true;
            await this.plugin.saveSettings();
        }
    }

    onOpen() {
        const { contentEl } = this;
        contentEl.empty();
        
        contentEl.createEl('h2', { text: '🤖 Welcome to AI Semantic Links!' });
        
        const introDiv = contentEl.createEl('div');
        introDiv.style.padding = '20px 0';
        
        introDiv.createEl('h3', { text: 'How does it work?' });
        const howItWorks = introDiv.createEl('div');
        howItWorks.style.marginBottom = '20px';
        howItWorks.innerHTML = `
            <p><strong>1. Indexing:</strong> The plugin analyzes your notes using AI (OpenAI GPT) and creates 10-15 semantic tags for each note.</p>
            <p><strong>2. Finding connections:</strong> The Weighted Jaccard Index algorithm compares tags between notes, considering tag rarity (IDF).</p>
            <p><strong>3. Title bonus:</strong> If note titles are semantically similar, a bonus is added to similarity.</p>
            <p><strong>4. Automatic updates:</strong> New and modified notes are indexed automatically (with 15 sec delay to save API calls).</p>
        `;
        
        introDiv.createEl('h3', { text: 'What do you need to get started?' });
        const requirements = introDiv.createEl('div');
        requirements.style.marginBottom = '20px';
        requirements.innerHTML = `
            <p>⚠️ <strong>External API required:</strong> The plugin requires an OpenAI API key to work</p>
            <p>✅ <strong>OpenAI API key</strong> - get it at <a href="https://platform.openai.com/api-keys" target="_blank">platform.openai.com</a></p>
            <p>✅ <strong>Select a model</strong> - GPT-4o-mini is used by default (cheap and fast)</p>
            <p>✅ <strong>Configure similarity threshold</strong> - recommended 20-30% for optimal balance</p>
        `;
        
        introDiv.createEl('h3', { text: 'Important to know:' });
        const important = introDiv.createEl('div');
        important.style.marginBottom = '20px';
        important.innerHTML = `
            <p>⚠️ <strong>Requires external API:</strong> The plugin works only with OpenAI API. Without an API key, the plugin will not work.</p>
            <p>⚠️ <strong>OpenAI only:</strong> The plugin works only with OpenAI models (GPT-3.5, GPT-4, GPT-4o-mini, etc.)</p>
            <p>💰 <strong>Cost:</strong> GPT-4o-mini is very cheap (~$0.01-0.02 per 1000 notes)</p>
            <p>💾 <strong>Caching:</strong> Each note is indexed once until it changes</p>
            <p>🔄 <strong>Reindexing:</strong> Use the "Reindex current note" command to update tags</p>
        `;
        
        const buttonDiv = contentEl.createEl('div');
        buttonDiv.style.display = 'flex';
        buttonDiv.style.gap = '10px';
        buttonDiv.style.justifyContent = 'flex-end';
        buttonDiv.style.marginTop = '20px';
        
        const gotItButton = buttonDiv.createEl('button', { text: 'Got it, let\'s start!' });
        gotItButton.className = 'mod-cta';
        gotItButton.onclick = async () => {
            this.plugin.settings.hasSeenIntro = true;
            await this.plugin.saveSettings();
            this.close();
            // Открываем настройки
            (this.app as any).setting.open();
            (this.app as any).setting.openTabById(this.plugin.manifest.id);
        };
    }
}

// --- MODAL FOR INDEXED NOTES ---

class IndexedNotesModal extends Modal {
    indexedNotes: Array<{filename: string, tags: string[], lastModified: number}>;
    plugin: SimilarNotesPlugin;

    constructor(app: App, indexedNotes: Array<{filename: string, tags: string[], lastModified: number}>, plugin: SimilarNotesPlugin) {
        super(app);
        this.indexedNotes = indexedNotes;
        this.plugin = plugin;
    }

    onOpen() {
        const { contentEl } = this;
        contentEl.empty();
        
        contentEl.createEl('h2', { text: `Indexed Notes (${this.indexedNotes.length})` });
        
        if (this.indexedNotes.length === 0) {
            contentEl.createEl('p', { text: 'No indexed notes. Notes will be automatically indexed when opened or modified.' });
            return;
        }

        const searchInput = contentEl.createEl('input', {
            type: 'text',
            placeholder: '🔍 Search by name or tags...',
            cls: 'indexed-notes-search'
        });
        searchInput.style.width = '100%';
        searchInput.style.padding = '8px';
        searchInput.style.marginBottom = '10px';
        searchInput.style.borderRadius = '4px';
        searchInput.style.border = '1px solid var(--background-modifier-border)';

        const listContainer = contentEl.createEl('div', { cls: 'indexed-notes-list-container' });
        listContainer.style.maxHeight = '60vh';
        listContainer.style.overflowY = 'auto';
        listContainer.style.marginTop = '10px';

        let filteredNotes = [...this.indexedNotes];

        const renderList = () => {
            listContainer.empty();
            
            if (filteredNotes.length === 0) {
                listContainer.createEl('p', { text: 'Ничего не найдено', cls: 'text-muted' });
                return;
            }

            filteredNotes.forEach(note => {
                const item = listContainer.createEl('div', { cls: 'indexed-note-item' });
                item.style.padding = '10px';
                item.style.marginBottom = '8px';
                item.style.borderRadius = '6px';
                item.style.backgroundColor = 'var(--background-secondary)';
                item.style.border = '1px solid var(--background-modifier-border)';
                item.style.cursor = 'pointer';

                const header = item.createEl('div', { cls: 'indexed-note-header' });
                header.style.display = 'flex';
                header.style.justifyContent = 'space-between';
                header.style.alignItems = 'center';
                header.style.marginBottom = '6px';

                const filenameEl = header.createEl('strong', { text: note.filename });
                filenameEl.style.color = 'var(--text-normal)';
                filenameEl.style.fontSize = '0.95em';

                const dateEl = header.createEl('span', { 
                    text: new Date(note.lastModified).toLocaleDateString('ru-RU') 
                });
                dateEl.style.fontSize = '0.75em';
                dateEl.style.color = 'var(--text-muted)';

                const tagsContainer = item.createEl('div', { cls: 'indexed-note-tags' });
                tagsContainer.style.display = 'flex';
                tagsContainer.style.flexWrap = 'wrap';
                tagsContainer.style.gap = '4px';
                tagsContainer.style.marginTop = '6px';

                note.tags.forEach(tag => {
                    const tagEl = tagsContainer.createEl('span', { 
                        text: tag, 
                        cls: 'indexed-tag' 
                    });
                    tagEl.style.padding = '2px 6px';
                    tagEl.style.backgroundColor = 'var(--background-modifier-border)';
                    tagEl.style.borderRadius = '4px';
                    tagEl.style.fontSize = '0.75em';
                    tagEl.style.color = 'var(--text-muted)';
                });

                item.onclick = () => {
                    const file = this.app.vault.getMarkdownFiles().find(f => f.basename === note.filename);
                    if (file) {
                        this.app.workspace.openLinkText(file.path, '', false);
                        this.close();
                    }
                };

                item.onmouseenter = () => {
                    item.style.backgroundColor = 'var(--background-modifier-hover)';
                };
                item.onmouseleave = () => {
                    item.style.backgroundColor = 'var(--background-secondary)';
                };
            });
        };

        searchInput.oninput = (e) => {
            const query = (e.target as HTMLInputElement).value.toLowerCase().trim();
            if (query === '') {
                filteredNotes = [...this.indexedNotes];
            } else {
                filteredNotes = this.indexedNotes.filter(note => 
                    note.filename.toLowerCase().includes(query) ||
                    note.tags.some(tag => tag.toLowerCase().includes(query))
                );
            }
            renderList();
        };

        renderList();
    }

    onClose() {
        const { contentEl } = this;
        contentEl.empty();
    }
}