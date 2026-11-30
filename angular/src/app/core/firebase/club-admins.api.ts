import { Injectable, inject } from '@angular/core';
import type { ClubInvite } from '../registration/registration';
import { FirebaseConnection } from './firebase-connection';

/** Ein Vereinsadmin (`clubs/{clubId}/admins/{uid}`). Die E-Mail steht nur bei Admins, die per Admincode kamen. */
export interface ClubAdminEntry {
  readonly uid: string;
  readonly email: string | null;
}

function toDate(value: unknown): Date | null {
  return (value as { toDate?: () => Date } | null | undefined)?.toDate?.() ?? null;
}

/**
 * Weitere Vereinsadmins (SCRUM-289): Admins des Vereins auflisten und entfernen (nie sich selbst – prüfen auch die
 * Regeln), Admincodes (`clubInvites` mit `kind: "admin"`, ohne Team) anlegen und auflisten. Einlösen: Registrierung.
 */
@Injectable({ providedIn: 'root' })
export class ClubAdminsApi {
  private readonly connection = inject(FirebaseConnection);

  async readAdmins(clubId: string): Promise<ClubAdminEntry[]> {
    const { db } = await this.connection.get();
    const { collection, getDocs } = await import('firebase/firestore');
    const snapshot = await getDocs(collection(db, 'clubs', clubId, 'admins'));
    return snapshot.docs.map((entry) => {
      const email = entry.data()['email'];
      return { uid: entry.id, email: typeof email === 'string' && email ? email : null };
    });
  }

  /** Offene Admincodes des Vereins (Liste nur mit Filter clubId, wie die Regel verlangt). */
  async readAdminInvites(clubId: string): Promise<ClubInvite[]> {
    const { db } = await this.connection.get();
    const { collection, getDocs, query, where } = await import('firebase/firestore');
    const snapshot = await getDocs(query(collection(db, 'clubInvites'), where('clubId', '==', clubId)));
    return snapshot.docs
      .filter((entry) => entry.data()['kind'] === 'admin')
      .map((entry) => {
        const data = entry.data();
        return {
          code: entry.id,
          kind: 'admin' as const,
          clubId,
          teamId: '',
          expiresAt: toDate(data['expiresAt']),
          email: typeof data['email'] === 'string' && data['email'] ? data['email'] : null,
        };
      });
  }

  async createAdminInvite(invite: { code: string; clubId: string; expiresAt: Date; email: string | null; createdBy: string }): Promise<void> {
    const { db } = await this.connection.get();
    const { Timestamp, doc, serverTimestamp, setDoc } = await import('firebase/firestore');
    await setDoc(doc(db, 'clubInvites', invite.code), {
      kind: 'admin',
      clubId: invite.clubId,
      teamId: '',
      expiresAt: Timestamp.fromDate(invite.expiresAt),
      createdAt: serverTimestamp(),
      email: invite.email,
      createdBy: invite.createdBy,
    });
  }

  async removeAdmin(clubId: string, uid: string): Promise<void> {
    const { db } = await this.connection.get();
    const { deleteDoc, doc } = await import('firebase/firestore');
    await deleteDoc(doc(db, 'clubs', clubId, 'admins', uid));
  }

  async deleteInvite(code: string): Promise<void> {
    const { db } = await this.connection.get();
    const { deleteDoc, doc } = await import('firebase/firestore');
    await deleteDoc(doc(db, 'clubInvites', code));
  }
}
