import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { SessionService } from '../../core/auth/session.service';
import { ClubAdminsService } from '../../core/club/club-admins.service';
import { formatInviteCode } from '../../core/registration/registration';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';

/**
 * Vereinsadmins eines Vereins (SCRUM-289) in der Vereinsübersicht: Liste, „Vereinsadmin einladen“ (Admincode wie der
 * Trainercode), offene Codes zurückziehen und andere Admins entfernen – sich selbst nicht.
 */
@Component({
  selector: 'tk-club-admins',
  imports: [Button, Card],
  templateUrl: './club-admins.html',
  styleUrl: './club.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClubAdmins {
  readonly clubId = input.required<string>();

  protected readonly admins = inject(ClubAdminsService);
  protected readonly me = inject(SessionService).uid;
  protected readonly state = computed(() => this.admins.byClub()[this.clubId()] ?? null);
  protected readonly created = computed(() => {
    const created = this.admins.created();
    return created?.clubId === this.clubId() ? created : null;
  });
  protected readonly inviting = signal(false);
  protected readonly email = signal('');
  protected readonly copied = signal(false);
  /** Rückfrage vor dem Entfernen: uid. */
  protected readonly confirmRemove = signal<string | null>(null);
  protected readonly format = formatInviteCode;

  constructor() {
    effect(() => {
      const clubId = this.clubId();
      untracked(() => void this.admins.load(clubId));
    });
  }

  protected startInvite(): void {
    this.inviting.set(true);
    this.email.set('');
    this.copied.set(false);
    this.admins.created.set(null);
    this.admins.error.set('');
  }

  protected async sendInvite(): Promise<void> {
    if (await this.admins.invite(this.clubId(), this.email(), location.origin)) {
      this.inviting.set(false);
      this.email.set('');
    }
  }

  protected async remove(uid: string): Promise<void> {
    if (this.confirmRemove() !== uid) {
      this.confirmRemove.set(uid);
      return;
    }
    await this.admins.remove(this.clubId(), uid);
    this.confirmRemove.set(null);
  }

  protected async copy(link: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(link);
      this.copied.set(true);
    } catch {
      this.copied.set(false);
    }
  }

  protected day(value: Date | null): string {
    return value ? value.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '–';
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
}
