# Publishing Checklist for Obsidian Community Plugins

## ✅ Pre-Publication Checklist (COMPLETED)

### Required Files
- [x] `manifest.json` - valid and complete
- [x] `README.md` - comprehensive English documentation
- [x] `LICENSE` - MIT license included
- [x] `main.js` - production build artifact
- [x] `styles.css` - optional styling
- [x] `versions.json` - version compatibility mapping

### Manifest Validation
- [x] `id` = "ai-semantic-links" (no "obsidian" in name)
- [x] `name` = "AI Semantic Links"
- [x] `version` = "1.0.0"
- [x] `minAppVersion` = "0.15.0"
- [x] `description` - English, clear, not misleading
- [x] `author` = "Nikita Shevchenko"
- [x] `authorUrl` = "mailto:shevnikser@gmail.com"
- [x] `isDesktopOnly` = false

### Version Consistency
- [x] `package.json` version: 1.0.0
- [x] `manifest.json` version: 1.0.0
- [x] `versions.json` mapping: "1.0.0" → "0.15.0"

### Documentation
- [x] README in English
- [x] Clear warning about external API usage (OpenAI)
- [x] Privacy & security section explaining data transmission
- [x] Installation instructions
- [x] Usage examples
- [x] Cost estimation
- [x] Disclaimer about not being affiliated with Obsidian/OpenAI

### Code Quality
- [x] TypeScript compiles without errors
- [x] No forbidden patterns (remote code execution, hidden telemetry)
- [x] External API usage clearly documented
- [x] API key stored locally
- [x] No automatic self-updates outside normal release process

---

## 📦 GitHub Release Preparation

### Before Creating Release

1. **Ensure all changes are committed**
   ```bash
   git status
   git add .
   git commit -m "Prepare for v1.0.0 release"
   git push
   ```

2. **Verify build artifacts exist**
   - [x] `main.js` (current size: ~35KB)
   - [x] `manifest.json`
   - [x] `styles.css`

3. **Create GitHub Release**
   - [ ] Tag: `1.0.0` (no "v" prefix!)
   - [ ] Release title: `1.0.0`
   - [ ] Attach assets: `main.js`, `manifest.json`, `styles.css`
   - [ ] Release notes describing features

### Release Assets Checklist

The following files MUST be attached as separate assets (not just in source.zip):
- [ ] `main.js`
- [ ] `manifest.json`
- [ ] `styles.css`

**Important:** Obsidian downloads these files directly from release assets, not from source code!

---

## 🚀 Submit to Community Plugins

### Step 1: Fork the Repository
- [ ] Fork https://github.com/obsidianmd/obsidian-releases

### Step 2: Edit `community-plugins.json`
- [ ] Add to the END of the array:
```json
{
  "id": "ai-semantic-links",
  "name": "AI Semantic Links",
  "author": "Nikita Shevchenko",
  "description": "Find similar notes using AI-powered semantic analysis. Requires OpenAI API key for external processing.",
  "repo": "your-github-username/ai-semantic-links"
}
```
- [ ] Replace `your-github-username` with actual GitHub username

### Step 3: Create Pull Request
- [ ] Use the PR template checklist
- [ ] Fill out all sections:
  - [ ] Tested on desktop (macOS/Windows/Linux)
  - [ ] Tested on mobile (if applicable)
  - [ ] Confirmed release assets exist
  - [ ] Confirmed version tag matches manifest
  - [ ] Confirmed no "obsidian" in plugin ID
  - [ ] Confirmed README exists and is clear
  - [ ] Confirmed LICENSE exists
  - [ ] External API usage clearly documented
  - [ ] No license violations in dependencies

### Step 4: Address Review Comments
- [ ] Respond to any reviewer feedback
- [ ] Make requested changes
- [ ] Re-test if needed

---

## ⚠️ Special Considerations for This Plugin

### External API Usage (OpenAI)
This plugin sends user data to external servers. **Extra scrutiny expected:**

✅ **What we've done correctly:**
- Clear warning in README (top section)
- Privacy & Security section explaining what data is sent
- Disclaimer about OpenAI privacy policy
- No hidden data collection
- API key stored locally
- Transparent about internet requirement

❌ **What to avoid:**
- Don't claim it's "official" or endorsed
- Don't hide the fact data leaves user's device
- Don't auto-send data without user setup (requires API key first)
- Don't fetch/execute remote code

### Potential Reviewer Questions

**Q: "Why does this send data externally?"**
A: The plugin uses OpenAI's GPT models to generate semantic tags. This requires sending note content to OpenAI API for analysis. This is clearly documented in README.

**Q: "Can it work offline?"**
A: No, the core functionality requires OpenAI API. However, cached tags work offline for previously indexed notes.

**Q: "Is user data safe?"**
A: Data is sent only to OpenAI API (user's own API key). No third-party servers. Subject to OpenAI's privacy policy (linked in README).

---

## 📋 Final Pre-Submit Checklist

Before clicking "Create Pull Request":
- [ ] GitHub repository is public
- [ ] Release `1.0.0` exists with correct tag
- [ ] `main.js`, `manifest.json`, `styles.css` attached to release as separate files
- [ ] README.md is in English and comprehensive
- [ ] LICENSE file exists
- [ ] manifest.json `id` matches entry in `community-plugins.json`
- [ ] No "v" in version tag
- [ ] Email/contact info correct (shevnikser@gmail.com)

---

## 🎉 After Approval

Once the PR is merged:
1. Plugin will appear in Community Plugins within ~24 hours
2. Users can search for "AI Semantic Links"
3. Obsidian will download files from your GitHub release

### Updating the Plugin

For future updates:
1. Update version in `manifest.json` and `package.json`
2. Update `versions.json` if changing `minAppVersion`
3. Run `npm run build`
4. Commit and push changes
5. Create new GitHub release with updated version
6. Attach updated `main.js`, `manifest.json`, `styles.css`
7. No need to update `obsidian-releases` - it auto-detects new versions!

---

## 📞 Support & Resources

- **Obsidian Plugin Guidelines:** https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines
- **Sample Plugins:** https://github.com/obsidianmd/obsidian-sample-plugin
- **Developer Docs:** https://docs.obsidian.md/Home
- **Community Discord:** https://discord.gg/obsidianmd

**Your Contact:**
- Email: shevnikser@gmail.com
- GitHub: (add your username)
