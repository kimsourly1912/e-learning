import Player from "@vimeo/player";

// Vimeo's official Player SDK, bundled with the app. It is given the iframe the app made (player.vimeo.com, the
// only Vimeo origin the player pages' CSP allows), so it never fetches Vimeo's oEmbed data from another host.

export interface VimeoPlayerLike {
  on: (event: "play" | "pause" | "ended" | "error", callback: () => void) => void;
  getCurrentTime: () => Promise<number>;
  destroy: () => Promise<void>;
}

export function createVimeoPlayer(frame: HTMLIFrameElement): VimeoPlayerLike {
  return new Player(frame);
}
