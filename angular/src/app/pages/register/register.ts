import { ChangeDetectionStrategy, Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MIN_PASSWORD_LENGTH } from '../../core/access/access';
import { AGE_GROUPS, formatInviteCode, normalizeInviteCode, suggestTeamName } from '../../core/registration/registration';
import { RegistrationService } from '../../core/registration/registration.service';
import { Button } from '../../ui/button/button';
import { InfoButton } from '../../ui/info-button/info-button';

const ACCOUNT_PARAM = 'konto';
const ACCOUNT_EXISTING = 'bestehend';

/**
 * Registrierung nur mit Einladungscode (SCRUM-181): Konto → E-Mail bestätigen → Verein/Team anlegen → Einstieg.
 * Den Code bekommt ein neuer Verein vom PO (Skript), ein neues Team im bestehenden Verein vom Vereinsadmin.
 */
@Component({
  selector: 'app-register',
  imports: [FormsModule, RouterLink, Button, InfoButton],
  templateUrl: './register.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Register implements OnDestroy {
  protected readonly reg = inject(RegistrationService);
  private readonly router = inject(Router);

  protected readonly minLength = MIN_PASSWORD_LENGTH;
  protected readonly ageGroups = AGE_GROUPS;
  /** Neues Konto oder „Ich habe schon ein Konto“ (z. B. nach dem Klick auf den Bestätigungslink). */
  protected readonly existing = signal(false);
  protected readonly showPassword = signal(false);
  /** SCRUM-290: schon angemeldet – der Code wird mit dem eigenen Konto eingelöst. */
  protected readonly signedIn = signal(false);

  protected code = '';
  protected email = '';
  protected password = '';
  protected repeat = '';

  protected clubName = '';
  protected readonly ageGroup = signal('');
  protected readonly ownAgeGroup = signal(false);
  protected teamName = '';
  private teamNameTouched = false;

  protected readonly stepNumber = computed(() => ({ account: 1, verify: 2, team: 3, done: 3 })[this.reg.step()]);
  /** Schrittanzeige je Weg: bestehendes Konto meldet sich an (statt ein Konto anzulegen). */
  protected readonly stepLabels = computed(() => [this.existing() ? 'Anmelden' : 'Konto', 'E-Mail', 'Team']);
  protected readonly formattedCode = computed(() => formatInviteCode(this.reg.invite()?.code ?? ''));

  constructor() {
    this.reg.begin(location.origin);
    const params = inject(ActivatedRoute).snapshot.queryParamMap;
    this.code = formatInviteCode(normalizeInviteCode(params.get('code') ?? '').slice(0, 16));
    // Rücksprung aus der Bestätigungsmail: Konto gibt es schon.
    // SCRUM-423: Die Wahl steht auch in der Adresse (?konto=bestehend) – sonst ginge sie beim Zurück-Schritt verloren.
    if (params.get('weiter') === '1' || params.get(ACCOUNT_PARAM) === ACCOUNT_EXISTING) this.existing.set(true);
    this.signedIn.set(this.reg.useSignedInAccount());
  }

  ngOnDestroy(): void {
    void this.reg.leave();
  }

  protected toggleExisting(): void {
    this.existing.set(!this.existing());
    // Adresse ohne neuen Verlaufseintrag anpassen, damit „Zurück“ denselben Weg wieder öffnet.
    void this.router.navigate([], {
      queryParams: { [ACCOUNT_PARAM]: this.existing() ? ACCOUNT_EXISTING : null, weiter: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    this.reg.error.set('');
    this.reg.accountErrors.set({});
  }

  protected async submitAccount(): Promise<void> {
    if (this.signedIn()) {
      await this.reg.joinWithSignedInAccount(this.code);
      return;
    }
    if (this.existing()) await this.reg.signIn({ code: this.code, email: this.email, password: this.password });
    else await this.reg.createAccount({ code: this.code, email: this.email, password: this.password, repeat: this.repeat });
    this.password = '';
    this.repeat = '';
  }

  protected chooseAgeGroup(value: string): void {
    this.ownAgeGroup.set(value === 'other');
    this.ageGroup.set(value === 'other' ? '' : value);
    this.suggest();
  }

  protected setOwnAgeGroup(value: string): void {
    this.ageGroup.set(value);
    this.suggest();
  }

  protected suggest(): void {
    if (this.teamNameTouched) return;
    const club = this.reg.invite()?.kind === 'club' ? this.clubName : this.reg.clubName();
    this.teamName = suggestTeamName(club, this.ageGroup());
  }

  protected touchTeamName(): void {
    this.teamNameTouched = true;
  }

  protected async submitTeam(): Promise<void> {
    // Trainercode (SCRUM-183): das Team besteht schon – direkt zur Übersicht statt zum Einstieg für neue Teams.
    // Admincode (SCRUM-289): kein Team – direkt in die Vereinsübersicht.
    const kind = this.reg.invite()?.kind;
    const done = await this.reg.createTeam({ clubName: this.clubName, ageGroup: this.ageGroup(), teamName: this.teamName });
    // Angemeldetes Konto (SCRUM-290): nur weiter, wenn das neue Team schon offen ist – sonst bleibt der Hinweis stehen.
    if (done && this.reg.opened()) await this.router.navigateByUrl(kind === 'admin' ? '/verein' : kind === 'trainer' ? '/start' : '/willkommen');
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement).value;
  }
}
