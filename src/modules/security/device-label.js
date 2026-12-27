const match = (value, rules) => rules.find(([pattern]) => pattern.test(value))?.[1] ?? null;

// A readable label only. User agents can be faked, so never use this for access decisions.
export function deviceLabel({ deviceName, platform, userAgent }) {
  if (deviceName) return deviceName;
  if (platform === "android") return "Android app";
  if (platform === "ios") return "iOS app";
  const agent = userAgent ?? "";
  // Order matters: Edge and Opera also contain "Chrome"; Chrome also contains "Safari".
  const browser = match(agent, [[/Edg(e|A|iOS)?\//, "Edge"], [/OPR\//, "Opera"], [/SamsungBrowser\//, "Samsung Internet"],
    [/(Firefox|FxiOS)\//, "Firefox"], [/(Chrome|CriOS)\//, "Chrome"], [/Safari\//, "Safari"]]);
  const system = match(agent, [[/iPhone/, "iPhone"], [/iPad/, "iPad"], [/Android/, "Android"],
    [/Windows/, "Windows"], [/Mac OS X/, "Mac"], [/CrOS/, "ChromeOS"], [/Linux/, "Linux"]]);
  if (browser && system) return `${browser} on ${system}`;
  return browser ?? system ?? "Unknown device";
}
