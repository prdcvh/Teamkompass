import { Injectable, inject } from '@angular/core';
import { KnowledgeApi } from '../firebase/knowledge.api';
import { LearningApi } from '../firebase/learning.api';
import { PuzzlesApi } from '../firebase/puzzles.api';
import { type TeamContent, type TeamContentDocs, hasTeamContent, readTeamContent } from './team-content';

/** Liest Wissen, Lernpfade und Rätsel einmalig für Export und Einspielen (SCRUM-576). */
@Injectable({ providedIn: 'root' })
export class TeamContentReader {
  private readonly apis = { knowledge: inject(KnowledgeApi), learning: inject(LearningApi), puzzles: inject(PuzzlesApi) };

  read(): Promise<TeamContentDocs> {
    return readTeamContent(this.apis);
  }

  /** Stand vor dem Einspielen; nur, wenn die Datei solche Inhalte enthält. */
  async readFor(content: TeamContent): Promise<TeamContentDocs | undefined> {
    return hasTeamContent(content) ? this.read() : undefined;
  }
}
