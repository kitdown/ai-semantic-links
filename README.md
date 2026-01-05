# AI Semantic Links

An plugin that discovers similar notes through AI-powered semantic analysis and tagging.

## ⚠️ Important: External API Required

**This plugin sends your note content to OpenAI's external API for processing.** It does not work without an OpenAI API key and active internet connection. Your notes are transmitted to OpenAI servers for semantic analysis.

- **External service:** OpenAI API (https://platform.openai.com)
- **What is sent:** Note titles and content (up to 4000 characters per note)
- **Purpose:** Generate semantic tags for similarity matching
- **Data storage:** Generated tags are cached locally; your API key is stored locally in plugin settings
- **Privacy:** No data is sent to any service other than OpenAI API

By using this plugin, you acknowledge that your note content will be processed by OpenAI's servers according to their privacy policy.

## Features

- 🤖 **AI-powered indexing**: Automatically analyzes notes and generates semantic tags using OpenAI GPT models
- 🔍 **Smart similarity matching**: Finds related notes based on semantic tags and title similarity
- 📊 **Visual similarity scores**: Shows percentage match and common tags between notes
- ⚙️ **Flexible display modes**: Compact or expanded view with customizable similarity threshold
- 💾 **Automatic caching**: Only indexes new or modified notes to minimize API costs
- 🎯 **Smart debouncing**: Waits 15 seconds after editing to avoid indexing every keystroke

## Installation

### Via Obsidian Community Plugins (recommended)

1. Open Settings in your vault
2. Navigate to Community plugins and disable Safe mode
3. Click Browse and search for "AI Semantic Links"
4. Install and enable the plugin

### Manual Installation

1. Download the latest release from GitHub
2. Extract `main.js`, `manifest.json`, and `styles.css` to:
   ```
   <your-vault>/.obsidian/plugins/ai-semantic-links/
   ```
3. Restart the app and enable the plugin in Settings → Community plugins

## Setup

### Required: OpenAI API Key

1. Get an API key from https://platform.openai.com/api-keys
2. Open Settings → AI Semantic Links
3. Enter your OpenAI API key
4. Choose a model (GPT-4o-mini recommended - fast and cost-effective)

### Optional Settings

- **Similarity threshold**: Minimum percentage to show results (recommended: 20-30%)
- **Display mode**: Compact (click to expand) or Expanded (always visible)
- **Excluded folders**: Folders to skip during indexing (one per line)

## Usage

### Automatic Discovery

- Open any note → similar notes appear automatically in the right sidebar panel

### Commands

- `Ctrl/Cmd + P` → "Open similar notes panel"
- `Ctrl/Cmd + P` → "Show indexed notes" (view all cached notes)
- `Ctrl/Cmd + P` → "Reindex all" (clear cache and rebuild)
- `Ctrl/Cmd + P` → "Reindex current note"

## How It Works

1. **Indexing**: When you create or modify a note, the plugin sends the content (up to 4000 characters) to OpenAI API
2. **Tag generation**: AI analyzes the content and generates 10-15 semantic tags (e.g., "psychology", "decision-making", "productivity")
3. **Similarity matching**: The Weighted Jaccard Index algorithm compares tags between notes, considering tag rarity (IDF - Inverse Document Frequency)
4. **Title boost**: If note titles are semantically similar, an additional similarity bonus is applied
5. **Caching**: Generated tags are stored locally to avoid re-processing unchanged notes

## Cost Estimation

- **Model**: GPT-4o-mini (most cost-effective)
- **Approximate cost**: $0.01-0.02 per 1,000 notes
- **Example**: 4,000 notes ≈ $0.04-0.08 total

Tags are cached locally, so you only pay for initial indexing and updates.

## Privacy & Security

- ✅ API key stored locally in plugin settings (not transmitted to third parties)
- ✅ Generated tags cached locally in plugin folder
- ⚠️ **Note content sent to OpenAI API** for semantic analysis
- ⚠️ **Internet connection required** for indexing new/modified notes
- ✅ No telemetry, tracking, or data collection by this plugin
- ⚠️ Your data is subject to [OpenAI's privacy policy](https://openai.com/policies/privacy-policy)

## Development

```bash
# Install dependencies
npm install

# Development build with auto-reload
npm run dev

# Production build
npm run build
```

## Support

For bug reports, feature requests, or questions:
- GitHub Issues: [Create an issue](https://github.com/your-username/ai-semantic-links/issues)
- Email: shevnikser@gmail.com

## License

MIT License - see [LICENSE](LICENSE) file for details

## Disclaimer

This plugin is an independent project and is not affiliated with, endorsed by, or sponsored by Obsidian or OpenAI. It is a third-party tool that uses external APIs.
