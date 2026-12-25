import { AudioEngine } from '@audio/AudioEngine';
import { assembleProjectFromSong, releaseComposerPreview } from '@audio/autocomposer/engine';
import type { Project } from '@shared/types/project';
import type { Take } from './session';

type Entry = {
  files: Take['files'];
  controller: AbortController;
  ready: Promise<Project>;
  project?: Project;
};

/** Owns only the disposable previews in the open composer, never the project sent to the timeline. */
export class PreviewBank {
  private entries = new Map<Take['song'], Entry>();

  constructor(private assemble = assembleProjectFromSong) {}

  prepare({ song, files }: Take): Promise<Project> {
    const existing = this.entries.get(song);
    if (existing) {
      // The editor can prune engine buffers independently of the modal.
      if (existing.files === files && !existing.project?.assets.some((a) => !AudioEngine.instance.hasBuffer(a.id)))
        return existing.ready;
      this.drop(song, existing);
    }
    const controller = new AbortController();
    const { signal } = controller;
    const entry: Entry = {
      files,
      controller,
      ready: this.assemble(song, files, signal).then((project) => {
        if (signal.aborted) {
          releaseComposerPreview(project);
          signal.throwIfAborted();
        }
        entry.project = project;
        return project;
      }).catch((error) => {
        if (this.entries.get(song) === entry) this.entries.delete(song);
        throw error;
      }),
    };
    this.entries.set(song, entry);
    return entry.ready;
  }

  retain(takes: Take[]) {
    for (const [song, entry] of this.entries) {
      if (!takes.some((t) => t.song === song && t.files === entry.files)) this.drop(song, entry);
    }
  }

  private drop(song: Take['song'], entry: Entry) {
    this.entries.delete(song);
    entry.controller.abort();
    if (entry.project) releaseComposerPreview(entry.project);
  }
}
