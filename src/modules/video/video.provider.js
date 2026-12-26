// Provider adapters translate user input to a stable provider-specific ID.
import AppError from "../../utils/AppError.js";

export function youtubeId(input) {
  const value = input.trim();
  const valid = /^[A-Za-z0-9_-]{11}$/;
  if (valid.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) throw Error();
    const host = url.hostname;
    let id;
    if (host === "youtu.be") id = /^\/([^/]+)\/?$/.exec(url.pathname)?.[1];
    else if (["youtube.com","www.youtube.com","m.youtube.com","www.youtube-nocookie.com"].includes(host)) {
      id = url.pathname === "/watch" ? url.searchParams.get("v") : /^\/(?:embed|shorts|live)\/([^/]+)\/?$/.exec(url.pathname)?.[1];
    }
    if (id && valid.test(id)) return id;
  } catch {}
  throw new AppError("Enter a valid YouTube video URL or video ID.",400);
}

const providers = {
  youtube: {
    normalize: youtubeId,
    embedUrl: id => `https://www.youtube-nocookie.com/embed/${id}`,
  },
};

export const videoProviders = Object.keys(providers);
export function normalizeVideo(provider, input) {
  if (!Object.hasOwn(providers,provider)) throw new AppError("Unsupported video provider.",400);
  return providers[provider].normalize(input);
}
export function previewUrl(provider,id) {
  if (!Object.hasOwn(providers,provider)) throw new AppError("Unsupported video provider.",400);
  return providers[provider].embedUrl(providers[provider].normalize(id));
}
