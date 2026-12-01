import { Injectable, inject, signal } from '@angular/core';
import { authErrorMessage, errorCode } from '../auth/auth-errors';
import { SessionService } from '../auth/session.service';
import { type ClubAdminEntry, ClubAdminsApi } from '../firebase/club-admins.api';
import { type ClubInvite, JOIN_CODE_DAYS, generateJoinCode, registrationLink } from '../registration/registration';

export interface ClubAdminsState {
  readonly admins: readonly ClubAdminEntry[];
  readonly invites: readonly ClubInvite[];
  /** Liste konnte nicht geladen werden. */
  readonly failed: boolean;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Weitere Vereinsadmins (SCRUM-289) in der Vereinsübersicht: Admins sehen, per Admincode einladen (wie der Trainercode:
 * 14 Tage, einmal, optional an eine E-Mail gebunden), Codes zurückziehen und andere Admins entfernen – nie sich selbst.
 * Was erlaubt ist, entscheiden die Regeln; die App zeigt nur an, was dort möglich ist.
 */
@Injectable({ providedIn: 'root' })
export class ClubAdminsService {
  private readonly api = inject(ClubAdminsApi);
  private readonly session = inject(SessionService);

  readonly byClub = signal<Readonly<Record<string, ClubAdminsState>>>({});
  readonly busy = signal(false);
  readonly error = signal('');
  readonly created = signal<{ clubId: string; code: string; link: string; expiresAt: Date } | null>(null);

  async load(clubId: string): Promise<void> {
    let state: ClubAdminsState;
    try {
      const [admins, invites] = await Promise.all([this.api.readAdmins(clubId), this.api.readAdminInvites(clubId)]);
      const me = this.session.uid();
      // Eigener Eintrag zuerst, dann nach E-Mail.
      const sorted = [...admins].sort((a, b) => Number(b.uid === me) - Number(a.uid === me) || (a.email ?? '~').localeCompare(b.email ?? '~'));
      state = { admins: sorted, invites, failed: false };
    } catch (error) {
      console.warn(error);
      state = { admins: [], invites: [], failed: true };
    }
    this.byClub.update((all) => ({ ...all, [clubId]: state }));
  }

  async invite(clubId: string, rawEmail: string, origin: string, now: Date = new Date()): Promise<boolean> {
    const uid = this.session.uid();
    if (this.busy() || !uid) return false;
    const email = rawEmail.trim().toLowerCase();
    if (email && !EMAIL.test(email)) {
      this.error.set('Bitte eine gültige E-Mail-Adresse eingeben oder das Feld leer lassen.');
      return false;
    }
    return this.run('Einladung konnte nicht erstellt werden.', clubId, async () => {
      const code = generateJoinCode();
      const expiresAt = new Date(now.getTime() + JOIN_CODE_DAYS * 24 * 60 * 60 * 1000);
      await this.api.createAdminInvite({ code, clubId, expiresAt, email: email || null, createdBy: uid });
      this.created.set({ clubId, code, link: registrationLink(origin, code), expiresAt });
    });
  }

  revoke(clubId: string, code: string): Promise<boolean> {
    return this.run('Einladung konnte nicht zurückgezogen werden.', clubId, () => this.api.deleteInvite(code));
  }

  /** Anderen Admin entfernen. Sich selbst nicht (sonst bliebe der Verein evtl. ohne Admin) – die Regeln verbieten es auch. */
  remove(clubId: string, uid: string): Promise<boolean> {
    if (uid === this.session.uid()) return Promise.resolve(false);
    return this.run('Vereinsadmin konnte nicht entfernt werden.', clubId, () => this.api.removeAdmin(clubId, uid));
  }

  private async run(failure: string, clubId: string, action: () => Promise<void>): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(true);
    this.error.set('');
    try {
      await action();
      await this.load(clubId);
      return true;
    } catch (error) {
      this.error.set(`${failure} ${authErrorMessage(errorCode(error), this.session.role())}`);
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
