// Notes inside a folder, found by walking that folder rather than listing every file in the vault:
// the plugin only ever sees the folders its settings point at.

import { App, TFile, TFolder, Vault, normalizePath } from "obsidian";

/**
 * Markdown notes in `folder` and its subfolders. With `withFolderNote`, also the folder's own note
 * beside it (`Folder.md`). An empty folder setting means none, not the whole vault.
 */
export function notesIn(app: App, folder: string, withFolderNote = false): TFile[] {
  const clean = folder.trim().replace(/^\/+|\/+$/g, "");
  if (!clean) return [];
  const out: TFile[] = [];
  const root = app.vault.getAbstractFileByPath(normalizePath(clean));
  if (root instanceof TFolder) {
    Vault.recurseChildren(root, (f) => {
      if (f instanceof TFile && f.extension === "md") out.push(f);
    });
  }
  if (withFolderNote) {
    const note = app.vault.getAbstractFileByPath(normalizePath(`${clean}.md`));
    if (note instanceof TFile) out.push(note);
  }
  return out;
}

/** The same over several folders, each note once even where the folders nest. */
export function notesInAll(app: App, folders: string[], withFolderNote = false): TFile[] {
  const seen = new Set<string>();
  const out: TFile[] = [];
  for (const folder of folders) {
    for (const file of notesIn(app, folder, withFolderNote)) {
      if (seen.has(file.path)) continue;
      seen.add(file.path);
      out.push(file);
    }
  }
  return out;
}
