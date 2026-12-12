// Polite fetching: we say who we are, obey robots.txt, and never retry through a block.
export const USER_AGENT = "pokpokBot/1.0 (personal price tracker; reads public catalogue JSON a few times a day)";

export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function getText(url: string, headers: Record<string, string> = {}, timeoutMs = 20000): Promise<{ status: number; text: string }> {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json,text/plain,*/*", "Accept-Language": "en-AU", ...headers },
    signal: AbortSignal.timeout(timeoutMs),
    redirect: "follow",
  });
  return { status: res.status, text: await res.text() };
}

export async function getJson(url: string): Promise<any> {
  const { status, text } = await getText(url);
  if (status !== 200) throw new Error(`${new URL(url).hostname} answered ${status}`);
  return JSON.parse(text);
}

// The Disallow rules that apply to us: our own group if the site names us, otherwise the "*" group.
export function parseRobots(text: string, agent = "pokpokbot"): string[] {
  const groups = new Map<string, string[]>();
  let agents: string[] = [];
  let inRules = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const field = m[1].toLowerCase();
    const value = m[2].trim();
    if (field === "user-agent") {
      if (inRules) (agents = []), (inRules = false);
      agents.push(value.toLowerCase());
      if (!groups.has(value.toLowerCase())) groups.set(value.toLowerCase(), []);
    } else if (field === "disallow") {
      inRules = true;
      if (value) for (const a of agents) groups.get(a)!.push(value);
    } else if (field === "allow") inRules = true;
  }
  const own = [...groups.keys()].find((a) => a !== "*" && agent.includes(a));
  return groups.get(own ?? "*") ?? [];
}

export function allowed(path: string, disallow: string[]): boolean {
  return !disallow.some((rule) => {
    const re = new RegExp("^" + rule.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$"));
    return re.test(path);
  });
}
