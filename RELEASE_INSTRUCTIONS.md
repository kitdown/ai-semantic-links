# 🚀 Creating GitHub Release - Step by Step

## Your Repository
**URL:** https://github.com/kitdown/ai-semantic-links

---

## Steps to Create Release 1.0.0

### 1. Go to Releases Page
Open this link: https://github.com/kitdown/ai-semantic-links/releases/new?tag=1.0.0

### 2. Fill in Release Information

**Tag:** `1.0.0` (already pre-filled)
**Target:** `main` branch
**Release title:** `1.0.0 - Initial Release`

**Description:**
```markdown
# AI Semantic Links - Initial Release

Discover similar notes through AI-powered semantic analysis using OpenAI GPT models.

## ⚠️ Important
**This plugin requires an OpenAI API key.** Your note content is sent to OpenAI's API for semantic analysis.

## ✨ Features

- 🤖 **AI-Powered Tagging**: Automatically generates 10-15 semantic tags per note using GPT-4o-mini
- 🔍 **Smart Similarity Matching**: Uses Weighted Jaccard Index algorithm with IDF scoring
- 📊 **Visual Scores**: Shows percentage match and common tags between notes
- 💾 **Smart Caching**: Only indexes new/modified notes to minimize API costs
- 🎯 **Debounced Indexing**: Waits 15 seconds after editing to avoid unnecessary API calls
- 📦 **Flexible Display**: Compact or expanded view modes
- ⚡ **Real-time Updates**: Similar notes appear automatically in sidebar

## 💰 Cost Estimation

- **Model**: GPT-4o-mini (most cost-effective)
- **Approximate cost**: $0.01-0.02 per 1,000 notes
- **Example**: 4,000 notes ≈ $0.04-0.08 total

## 📦 Installation

1. Download and extract the release files
2. Copy `main.js`, `manifest.json`, and `styles.css` to:
   `<your-vault>/.obsidian/plugins/ai-semantic-links/`
3. Restart Obsidian and enable the plugin
4. Get your OpenAI API key from https://platform.openai.com/api-keys
5. Enter the key in plugin settings

## 🔒 Privacy & Security

- ✅ API key stored locally
- ✅ Tags cached locally
- ⚠️ Note content sent to OpenAI API for analysis
- ⚠️ Internet connection required
- ✅ No telemetry or tracking by this plugin

## 📖 Documentation

- Full documentation: [README.md](https://github.com/kitdown/ai-semantic-links/blob/main/README.md)
- Publishing guide: [PUBLISHING.md](https://github.com/kitdown/ai-semantic-links/blob/main/PUBLISHING.md)

## 🐛 Support

- Issues: https://github.com/kitdown/ai-semantic-links/issues
- Email: shevnikser@gmail.com

## ⚖️ License

MIT License - see [LICENSE](https://github.com/kitdown/ai-semantic-links/blob/main/LICENSE)

---

**Disclaimer:** This plugin is an independent project and is not affiliated with, endorsed by, or sponsored by Obsidian or OpenAI.
```

### 3. Attach Files

**IMPORTANT:** You must manually attach these 3 files as release assets:

**Files to attach:**
1. `main.js` - located in project root
2. `manifest.json` - located in project root
3. `styles.css` - located in project root

**How to attach:**
- Scroll down to "Attach binaries" section
- Drag and drop the 3 files OR click "choose them" to browse

**DO NOT skip this step!** Obsidian downloads these files directly from release assets.

### 4. Publish

- ✅ Check "Set as the latest release"
- ❌ Do NOT check "Set as a pre-release"
- Click **"Publish release"**

---

## ✅ Verification Checklist

After publishing, verify:
- [ ] Release appears at https://github.com/kitdown/ai-semantic-links/releases
- [ ] Tag is exactly `1.0.0` (no "v" prefix)
- [ ] Three assets are attached: `main.js`, `manifest.json`, `styles.css`
- [ ] Release is marked as "Latest"
- [ ] Description is properly formatted

---

## 📋 Next Steps: Submit to Obsidian Community Plugins

Once the release is published:

1. **Fork the repository:**
   https://github.com/obsidianmd/obsidian-releases

2. **Edit `community-plugins.json`:**
   Add this entry at the END of the array:
   ```json
   {
     "id": "ai-semantic-links",
     "name": "AI Semantic Links",
     "author": "Nikita Shevchenko",
     "description": "Find similar notes using AI-powered semantic analysis. Requires OpenAI API key for external processing.",
     "repo": "kitdown/ai-semantic-links"
   }
   ```

3. **Create Pull Request:**
   - Use the PR template
   - Check all boxes in the checklist
   - Wait for review (usually 1-3 days)

4. **After approval:**
   Plugin will appear in Community Plugins browser within ~24 hours!

---

## 📞 Questions?

- Documentation: [PUBLISHING.md](PUBLISHING.md)
- Email: shevnikser@gmail.com
- GitHub: https://github.com/kitdown

Good luck! 🎉
