import { announceCleared, onClearedElsewhere } from './other-tabs';

describe('andere Tabs nach dem Löschen (SCRUM-573)', () => {
  it('lädt bei einer Meldung aus einem anderen Tab neu, nicht bei der eigenen', async () => {
    const action = vi.fn();
    const stop = onClearedElsewhere(action);
    const other = new BroadcastChannel('teamkompass-device-data');
    try {
      announceCleared();
      other.postMessage('anderer-tab');
      await vi.waitFor(() => expect(action).toHaveBeenCalled());
      expect(action).toHaveBeenCalledOnce();
    } finally {
      other.close();
      stop();
    }
  });
});
