# Inky 1.3 · User Guide

## Install and choose a language

Run **Inky-Setup-1.3.0-x64.exe** on Windows 10 or 11 x64. Choose English or Simplified Chinese. Inky installs for the current user, without administrator privileges. Open it from the Start menu. For the portable edition, extract the entire ZIP folder and run **Inky.exe**.

Choose **Theme → Language** or **File → Preferences** to switch between English and 简体中文. In Chinese, look for **主题 → 界面语言**. Inky remembers your language without changing the contents or names of any notes. **Help → Open Sample Library** opens the examples for your current language.

Setup can optionally add Inky to **Open with** for .md and .markdown. This is off by default. It leaves the Windows default application unchanged. Repeated launches using the same profile open in the existing window.

## Software updates

To upgrade from an earlier release, save your work, exit Inky and run the 1.3.0 installer once. Open **Help → Check for Updates…** or **File → Preferences → Software Update** to see your version and update source. By default, Inky checks the official GitHub Releases repository (`https://github.com/mrguangyong-arch/ink-markdown`) up to once every 24 hours on startup. You can also enter another GitHub repository URL or HTTPS address ending in /inky-update.json and choose **Save and Check**. Only packages signed with this publisher's update key are accepted.

Optional startup checks run at most once per 24 hours. Uncheck the box and save to disable them, or clear the URL and save to remove the source. Review release notes before downloading. You may skip a version, check again manually or cancel a download. **Save and Open Setup** saves your work, verifies the installer again and opens the installation wizard. Resolve any save conflict first. On a portable copy this installs Inky separately and leaves the original folder intact.

Back up your library and %APPDATA%\\Inky before updating. If a download fails, check the URL and retry. For manual recovery keep a trusted copy of your last installer and your backups. Portable users can also extract the next ZIP to a new folder.

## Read and organize

Open an existing Markdown file or a folder from the File menu. Opening a file outside the current library switches to its parent folder. The Files tab shows your folder tree. Use the Outline tab to jump to headings. Drag the sidebar edge to resize it and double-click to reset the width.

Click the star in the status bar to add a favorite. The File menu includes recent notes, favorites, Trash and PDF export. Search matches file paths and note contents and shows up to 100 results. Click the word count for more details.

## Write

Press Ctrl+N or click the new note icon. Right-click a folder to create a note inside it. Double-click a paragraph to edit it. Use Paragraph and Format to add headings, quotes, lists, emphasis, links and images. The active line shows its Markdown markers. The code button in the status bar switches to source mode.

Images already in the library use relative paths. Images imported from elsewhere and pasted PNGs are saved beside the note. When moving a note or saving a copy elsewhere, remember to move its images too.

| Action | Shortcut |
| --- | --- |
| New note / Save | Ctrl+N / Ctrl+S |
| Save as a new file | Ctrl+Shift+S |
| Open file / Open folder | Ctrl+O / Ctrl+Shift+O |
| Toggle reading and editing | Ctrl+E |
| Toggle source mode | Ctrl+/ |
| Toggle sidebar | Ctrl+Shift+L |
| Files / Outline | Ctrl+Shift+1 / Ctrl+Shift+2 |
| Search library / Find in note | Ctrl+K / Ctrl+F |
| Next / Previous match | Enter / Shift+Enter in Find |
| Bold / Italic | Ctrl+B / Ctrl+I |
| Undo / Redo | Ctrl+Z / Ctrl+Y |
| Increase / Decrease / Reset size | Ctrl+Plus / Ctrl+Minus / Ctrl+0 |
| Focus mode | F11 |
| Export PDF | Ctrl+P |

## Your files

Inky writes to ordinary UTF-8 Markdown files. Changes save about 0.8 seconds after typing stops. Wait for **Saved** before removing a drive. If another editor modifies the file, save a copy to keep both versions. Reloading discards unsaved changes.

Rename or move a note to Trash from its context menu. Restore it from **File → Trash**. The library’s .moye-trash folder stores deleted items until you restore them. Only empty folders can be deleted. Keep backups of your entire library.

On first launch Inky reads the previous 墨页 settings if available. Existing notes stay in their original locations. New sample libraries and preferences live under %APPDATA%\Inky. The portable and installed versions share these settings. Uninstall from Windows Settings → Apps. Uninstalling leaves notes and settings intact.

If replacement fails, setup attempts to restore the previous installation. If setup was interrupted, close Inky and run the same installer in the same directory. Keep .inky-update until recovery finishes.

## Recovery and backups

Open **File → History & Backups**. If Inky quits unexpectedly, reopen the library to preview unsaved drafts. Dismissed prompts remain accessible under **Recover Drafts**. The last 30 pre-save versions per document are retained. Recover a copy to leave the original unchanged.

**Library Backups** keeps seven automatic snapshots, taken by default on the first saved change, move or rename each day. Turn this off per library or use **Back Up Now**. Manual copies are retained. Restore into a new folder to reopen the library with its favorites, recent files and collapsed folders. Backups include Markdown, supported local images and empty folders, up to 10,000 files and 512 MB. Trash, hidden entries, symlinks, unsupported file types and the update source are excluded.

Drafts, history and backups are ordinary local files in %APPDATA%\Inky\.inky-safety. They persist after uninstall and after emptying Trash. Opening a file outside the library makes its parent folder the library. Check the scope before saving. Keep a separate copy of important notes on another device.

## Organize, export and troubleshoot

- Drop a single Markdown file or folder into Inky to open it. Drag a note onto a sidebar folder or choose **Move to…**. Optionally copy referenced local images and keep the originals. Inky adjusts supported relative links when moving or renaming. Check links with unusual syntax or in unreadable or oversized files.
- Select items in Trash and review their names and size before confirming permanent deletion. Search keeps an in-memory text cache. Load more matches at the bottom of the list.
- Write inline math as $x^2$ or place double dollar signs on separate lines around a display equation. Use a fenced mermaid block for diagrams. Invalid diagrams fall back to source. Choose **File → Export HTML…** for an offline page with fonts and available images, or Ctrl+P for PDF.
- **Help → Diagnostics & Feedback** previews environment information and session events. Add an optional note and export a local text file. No report is sent. **Preferences → Reset Appearance** preserves your language, files, favorites and update settings.

## Limits

Inky accepts UTF-8 .md and .markdown files up to 16 MB and image imports up to 25 MB. It supports tables, task lists, strikethrough, local raster images and syntax-highlighted code. Raw HTML and remote images are disabled. Dot-prefixed entries, node_modules and symbolic links are skipped. This local build is unsigned and does not include cloud sync. Updates require confirmation.
