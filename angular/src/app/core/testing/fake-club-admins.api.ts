import type { ClubAdminEntry, ClubAdminsApi } from '../firebase/club-admins.api';
import type { ClubInvite } from '../registration/registration';

/** Ersatz für {@link ClubAdminsApi} (SCRUM-289): Vereinsadmins und Admincodes im Speicher. */
export class FakeClubAdminsApi implements Pick<ClubAdminsApi, keyof ClubAdminsApi> {
  readonly calls: string[] = [];
  admins = new Map<string, ClubAdminEntry[]>();
  invites: ClubInvite[] = [];
  error: unknown = null;

  async readAdmins(clubId: string): Promise<ClubAdminEntry[]> {
    return [...(this.admins.get(clubId) ?? [])];
  }

  async readAdminInvites(clubId: string): Promise<ClubInvite[]> {
    return this.invites.filter((invite) => invite.clubId === clubId);
  }

  async createAdminInvite(invite: { code: string; clubId: string; expiresAt: Date; email: string | null; createdBy: string }): Promise<void> {
    this.calls.push(`createAdminInvite:${invite.clubId}:${invite.email ?? ''}:${invite.createdBy}`);
    if (this.error) throw this.error;
    this.invites.push({ code: invite.code, kind: 'admin', clubId: invite.clubId, teamId: '', expiresAt: invite.expiresAt, email: invite.email });
  }

  async removeAdmin(clubId: string, uid: string): Promise<void> {
    this.calls.push(`removeAdmin:${clubId}:${uid}`);
    if (this.error) throw this.error;
    this.admins.set(clubId, (this.admins.get(clubId) ?? []).filter((admin) => admin.uid !== uid));
  }

  async deleteInvite(code: string): Promise<void> {
    this.calls.push(`deleteInvite:${code}`);
    this.invites = this.invites.filter((invite) => invite.code !== code);
  }
}
