const HINT_KEY = "signed-in";
const CHANNEL = "session";

type Listener = () => void;

/**
 * Holds the access token in memory only, so injected scripts cannot read it
 * from storage. The refresh token stays in an httpOnly cookie.
 */
export class Session {
  private current: string | null = null;
  private readonly endListeners = new Set<Listener>();
  private readonly channel = new BroadcastChannel(CHANNEL);

  constructor() {
    this.channel.addEventListener("message", () => {
      this.clear();
    });
  }

  get token(): string | null {
    return this.current;
  }

  /** Not a credential. It only avoids a failing refresh for new visitors. */
  get mayBeRestored(): boolean {
    return localStorage.getItem(HINT_KEY) !== null;
  }

  start(token: string): void {
    this.current = token;
    localStorage.setItem(HINT_KEY, "1");
  }

  /** Ends the session here and in every other open tab. */
  end(): void {
    this.channel.postMessage("ended");
    this.clear();
  }

  onEnd(listener: Listener): () => void {
    this.endListeners.add(listener);
    return () => {
      this.endListeners.delete(listener);
    };
  }

  private clear(): void {
    this.current = null;
    localStorage.removeItem(HINT_KEY);
    for (const listener of this.endListeners) {
      listener();
    }
  }
}
