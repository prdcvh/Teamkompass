import { Injectable, inject, signal } from '@angular/core';
import { authErrorMessage, errorCode } from '../auth/auth-errors';
import { AuthService } from '../auth/auth.service';
import { TeamAccess } from '../auth/team-access';
import { TeamSwitch } from '../auth/team-switch.service';
import { AuthApi } from '../firebase/auth.api';
import { RegistrationApi } from '../firebase/registration.api';
import type { FirebaseUser, MemberRecord } from '../firebase/types';
import {
  type AccountDraft,
  type AccountErrors,
  type ClubInvite,
  type TeamDraft,
  type TeamErrors,
  inviteProblem,
  inviteProblemText,
  normalizeInviteCode,
  registrationWrites,
  validateAccountDraft,
  validateTeamDraft,
} from './registration';

/** account: Konto anlegen oder anmelden · verify: E-Mail bestätigen · team: Verein/Team anlegen · done: fertig. */
export type RegistrationStep = 'account' | 'verify' | 'team' | 'done';

/**
 * Ablauf der Registrierung nur mit Einladung (SCRUM-181): Konto mit E-Mail und Passwort (Richtlinie SCRUM-58),
 * E-Mail bestätigen, Code prüfen, Verein/Team anlegen – alles Weitere entscheidet firestore.rules.
 */
@Injectable({ providedIn: 'root' })
export class RegistrationService {
  private readonly api = inject(RegistrationApi);
  private readonly authApi = inject(AuthApi);
  private readonly auth = inject(AuthService);
  private readonly teamAccess = inject(TeamAccess);
  private readonly teamSwitch = inject(TeamSwitch);

  /** SCRUM-290: Code mit dem schon angemeldeten Konto einlösen (ohne Abmelden). */
  readonly signedIn = signal(false);
  /** Nach dem Beitritt mit angemeldetem Konto: ist das neue Team schon geöffnet? Sonst steht es unter „Team wechseln“. */
  readonly opened = signal(true);
  readonly step = signal<RegistrationStep>('account');
  readonly busy = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly accountErrors = signal<AccountErrors>({});
  readonly teamErrors = signal<TeamErrors>({});
  readonly invite = signal<ClubInvite | null>(null);
  /** Bei einem Beitrittscode: Name des bestehenden Vereins. */
  readonly clubName = signal('');
  readonly email = signal('');
  readonly teamId = signal<string | null>(null);

  private code = '';
  private user: FirebaseUser | null = null;
  private origin = '';
  private teams = new Map<string, MemberRecord>();

  /** Seite geöffnet: ab jetzt wird ein Konto ohne Team nicht gleich wieder abgemeldet. */
  begin(origin: string): void {
    this.origin = origin;
    this.step.set('account');
    this.error.set('');
    this.notice.set('');
    this.accountErrors.set({});
    this.teamErrors.set({});
    this.invite.set(null);
    this.teamId.set(null);
    this.user = null;
    this.signedIn.set(false);
    this.opened.set(true);
    this.auth.beginRegistration();
  }

  /**
   * SCRUM-290: Wer schon angemeldet ist (z. B. Trainer in einem Team), löst den Code mit diesem Konto ein – kein
   * Abmelden, keine neue Registrierung. Gibt es kein angemeldetes Konto, bleibt es beim normalen Ablauf.
   */
  useSignedInAccount(): boolean {
    const user = this.auth.signedInUser;
    if (!user) return false;
    this.user = user;
    this.email.set(user.email ?? '');
    this.signedIn.set(true);
    return true;
  }

  /** Schritt 1 mit angemeldetem Konto: Code prüfen, Rolle prüfen, dann wie sonst weiter (E-Mail-Bestätigung, Code lesen). */
  async joinWithSignedInAccount(rawCode: string): Promise<void> {
    if (this.busy() || !this.user) return;
    const codeError = validateAccountDraft({ code: rawCode, email: 'a@b.de', password: 'Aa345678901234', repeat: 'Aa345678901234' }).code;
    this.accountErrors.set(codeError ? { code: codeError } : {});
    this.error.set('');
    if (codeError) return;
    this.code = normalizeInviteCode(rawCode);
    this.busy.set(true);
    try {
      this.teams = await this.teamAccess.find(this.user);
    } catch (error) {
      this.error.set(authErrorMessage(errorCode(error)));
      this.busy.set(false);
      return;
    }
    this.busy.set(false);
    // Ein Trainer-Zugang ist nur für Trainer-Konten gedacht; ein Spieler-/Eltern-Konto bekommt ihn nicht „nebenbei“.
    if (!this.user.email || ![...this.teams.values()].some((member) => member.role === 'trainer')) {
      this.error.set(
        'Mit diesem Konto bist du als Spieler oder Elternteil angemeldet. Einen Trainer-Code kannst du hier nicht einlösen. Melde dich ab und lege mit dem Code ein eigenes Trainer-Konto an.',
      );
      return;
    }
    await this.checkVerified();
  }

  /** Seite verlassen. Ein angefangenes Konto ohne Team wird abgemeldet (es kann später weitermachen). */
  async leave(): Promise<void> {
    this.auth.endRegistration();
    // Ein schon angemeldetes Konto (SCRUM-290) bleibt angemeldet.
    if (this.user && this.step() !== 'done' && !this.signedIn()) {
      this.user = null;
      await this.authApi.signOut().catch(() => undefined);
    }
  }

  private continueUrl(): string {
    return `${this.origin}/registrieren?code=${encodeURIComponent(this.code)}&weiter=1`;
  }

  /** Schritt 1, neues Konto: anlegen und Bestätigungsmail schicken. */
  async createAccount(draft: AccountDraft): Promise<void> {
    if (this.busy()) return;
    const errors = validateAccountDraft(draft);
    this.accountErrors.set(errors);
    this.error.set('');
    if (Object.keys(errors).length) return;
    this.code = normalizeInviteCode(draft.code);
    const email = draft.email.trim();
    this.busy.set(true);
    try {
      this.user = await this.api.createAccount(email, draft.password, this.continueUrl());
      this.email.set(email);
      this.step.set('verify');
    } catch (error) {
      const code = errorCode(error);
      this.error.set(
        code.includes('email-already-in-use')
          ? 'Zu dieser E-Mail gibt es schon ein Konto. Wähle unten „Ich habe schon ein Konto“ und melde dich an.'
          : authErrorMessage(code),
      );
    } finally {
      this.busy.set(false);
    }
  }

  /** Schritt 1, Konto schon angelegt (z. B. nach dem Klick auf den Link in der Mail): anmelden und weitermachen. */
  async signIn(draft: Pick<AccountDraft, 'code' | 'email' | 'password'>): Promise<void> {
    if (this.busy()) return;
    const codeError = validateAccountDraft({ ...draft, password: 'Aa345678901234', repeat: 'Aa345678901234' }).code;
    const errors: AccountErrors = {};
    if (codeError) errors.code = codeError;
    if (!draft.email.trim()) errors.email = 'Bitte die E-Mail-Adresse eingeben.';
    if (!draft.password) errors.password = 'Bitte das Passwort eingeben.';
    this.accountErrors.set(errors);
    this.error.set('');
    if (Object.keys(errors).length) return;
    this.code = normalizeInviteCode(draft.code);
    this.busy.set(true);
    try {
      this.user = await this.authApi.signInWithEmail(draft.email.trim(), draft.password);
      this.email.set(this.user.email ?? draft.email.trim());
    } catch (error) {
      this.error.set(authErrorMessage(errorCode(error)));
      this.busy.set(false);
      return;
    }
    this.busy.set(false);
    if (this.user.emailVerified) await this.checkVerified();
    else this.step.set('verify');
  }

  /** Schritt 2: „Ich habe bestätigt“. */
  async checkVerified(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      if (!(await this.api.refreshVerified())) {
        this.step.set('verify');
        this.error.set('Die E-Mail-Adresse ist noch nicht bestätigt. Bitte auf den Link in der Mail klicken (auch im Spam-Ordner nachsehen).');
        return;
      }
      await this.loadInvite();
    } catch (error) {
      this.error.set(authErrorMessage(errorCode(error)));
    } finally {
      this.busy.set(false);
    }
  }

  async resend(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.api.sendVerification(this.continueUrl());
      this.notice.set('Die Mail ist noch einmal unterwegs.');
    } catch (error) {
      this.error.set(authErrorMessage(errorCode(error)));
    } finally {
      this.busy.set(false);
    }
  }

  private async loadInvite(): Promise<void> {
    let invite: ClubInvite | null;
    try {
      invite = await this.api.readInvite(this.code);
    } catch (error) {
      // Kein Lesezugriff = es gibt den Code nicht (oder die E-Mail ist für die Regeln noch nicht bestätigt).
      if (!errorCode(error).includes('permission-denied')) throw error;
      invite = null;
    }
    const problem = inviteProblem(invite, this.email());
    if (problem || !invite) {
      this.step.set('account');
      this.error.set(inviteProblemText(problem));
      return;
    }
    if (this.signedIn() && this.teams.has(invite.teamId)) {
      this.step.set('account');
      this.error.set('Mit diesem Konto bist du schon Mitglied in diesem Team. Du musst den Code nicht einlösen; das Team findest du unter „Team wechseln“.');
      return;
    }
    this.invite.set(invite);
    this.clubName.set(invite.kind !== 'club' ? await this.api.readClubName(invite.clubId).catch(() => '') : '');
    this.step.set('team');
  }

  /** Schritt 3: Verein/Team anlegen – ein einziger Schreibvorgang, der den Code verbraucht. */
  async createTeam(draft: TeamDraft): Promise<boolean> {
    const invite = this.invite();
    if (this.busy() || !invite || !this.user) return false;
    // Trainercode (SCRUM-183) und Admincode (SCRUM-289): es wird kein Team angelegt – nichts einzugeben.
    const errors = invite.kind === 'trainer' || invite.kind === 'admin' ? {} : validateTeamDraft(draft, invite.kind);
    this.teamErrors.set(errors);
    this.error.set('');
    if (Object.keys(errors).length) return false;
    this.busy.set(true);
    try {
      await this.api.commit(registrationWrites({ uid: this.user.uid, email: this.user.email ?? this.email(), invite, draft }));
    } catch (error) {
      const code = errorCode(error);
      this.error.set(
        code.includes('permission-denied')
          ? 'Das hat nicht geklappt: Der Code ist inzwischen benutzt, abgelaufen oder gilt nicht für dieses Konto. Bitte frage nach einem neuen Code.'
          : invite.kind === 'trainer' || invite.kind === 'admin'
            ? `Beitritt hat nicht geklappt. ${authErrorMessage(code)}`
            : `Verein/Team konnte nicht angelegt werden. ${authErrorMessage(code)}`,
      );
      this.busy.set(false);
      return false;
    }
    try {
      this.teamId.set(invite.teamId || null);
      this.step.set('done');
      if (invite.kind === 'admin') {
        // Admincode (SCRUM-289): kein Team – Zugang neu prüfen, danach Vereinsübersicht; gilt auch für schon angemeldete Konten (SCRUM-290).
        await this.auth.completeRegistration(this.user, null);
        return true;
      }
      if (this.signedIn()) {
        // SCRUM-290: Konto war schon angemeldet – ins neue Team wechseln; klappt das nicht, steht es unter „Team wechseln“.
        this.auth.endRegistration();
        const switched =
          this.auth.status() === 'chooseTeam'
            ? await this.auth.completeRegistration(this.user, invite.teamId).then(() => true)
            : await this.teamSwitch.switchTo(invite.teamId);
        this.opened.set(switched);
        return true;
      }
      await this.auth.completeRegistration(this.user, invite.teamId);
      return true;
    } finally {
      this.busy.set(false);
    }
  }
}
