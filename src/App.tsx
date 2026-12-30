import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent } from "react";
import { go, useRoute, useStored } from "./lib";
import { clearError, loadMe, useMe } from "./store";
import { Empty, Icon } from "./ui";
import Alerts from "./views/Alerts";
import Collection from "./views/Collection";
import Search from "./views/Search";
import SetPage from "./views/SetPage";
import Sets from "./views/Sets";
import { CardSheet, ItemSheet } from "./views/Sheets";
import Upcoming from "./views/Upcoming";

type Open = { card: number } | { item: string } | null;
const SheetContext = createContext<{ openCard: (id: number) => void; openItem: (key: string) => void }>({ openCard: () => {}, openItem: () => {} });
export const useSheets = () => useContext(SheetContext);

const TABS = [
  { to: "/", match: "", label: "Upcoming", icon: "calendar" },
  { to: "/sets", match: "sets", label: "Sets", icon: "box" },
  { to: "/collection", match: "collection", label: "Collection", icon: "cards" },
  { to: "/alerts", match: "alerts", label: "Alerts", icon: "bell" },
];

export default function App() {
  const route = useRoute();
  const me = useMe();
  const [open, setOpen] = useState<Open>(null);
  const prefersDark = typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
  const [theme, setTheme] = useStored<"day" | "night">("pokpok-theme", prefersDark ? "night" : "day");

  useEffect(() => void loadMe(), []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "night" ? "#17122b" : "#f4edff");
  }, [theme]);
  useEffect(() => {
    setOpen(null);
    window.scrollTo(0, 0);
  }, [route.path.join("/")]);

  // An open panel is a step in the browser's history, so the phone's Back button closes it instead of leaving the page.
  const show = useCallback((next: Open) => {
    if (!history.state?.panel) history.pushState({ panel: true }, "");
    setOpen(next);
  }, []);
  const openCard = useCallback((card: number) => show({ card }), [show]);
  const openItem = useCallback((item: string) => show({ item }), [show]);
  const close = useCallback(() => {
    if (history.state?.panel) history.back();
    else setOpen(null);
  }, []);
  useEffect(() => {
    const onPop = () => setOpen(null);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const section = route.path[0] ?? "";
  const active = section === "set" ? "sets" : section;
  const q = route.query.get("q") ?? "";

  return (
    <SheetContext.Provider value={{ openCard, openItem }}>
      <header className="top">
        <div className="top-in">
          <a className="brand" href="#/" aria-label="pokpok home">
            <span className="brand-mark" aria-hidden="true" />
            <span>
              pok<b>pok</b>
            </span>
          </a>
          <SearchBox initial={section === "search" ? q : ""} />
          <nav className="tabs" aria-label="Sections">
            {TABS.map((t) => (
              <a key={t.to} href={`#${t.to}`} className={active === t.match ? "on" : ""} aria-current={active === t.match ? "page" : undefined}>
                <Icon name={t.icon} size={22} fill={active === t.match && t.icon === "bell"} />
                <span>{t.label}</span>
              </a>
            ))}
          </nav>
          <button type="button" className="icon-btn theme" aria-label={theme === "night" ? "Switch to day theme" : "Switch to night theme"} onClick={() => setTheme(theme === "night" ? "day" : "night")}>
            <Icon name={theme === "night" ? "sun" : "moon"} />
          </button>
        </div>
      </header>

      {me.error && (
        <div className="banner" role="alert">
          <span>{me.error}</span>
          <button type="button" onClick={clearError}>
            Dismiss
          </button>
        </div>
      )}

      <main className="wrap">
        {section === "" && <Upcoming />}
        {section === "sets" && <Sets />}
        {section === "set" && route.path[1] && <SetPage setKey={route.path[1]} tab={route.path[2] === "cards" || route.path[2] === "value" ? route.path[2] : "shop"} />}
        {section === "collection" && <Collection />}
        {section === "alerts" && <Alerts />}
        {section === "search" && <Search q={q} />}
        {!["", "sets", "collection", "alerts", "search"].includes(section) && !(section === "set" && route.path[1]) && (
          <Empty title="Page not found">
            There is nothing at this address. <a href="#/">Go to Upcoming</a> or <a href="#/sets">browse sets</a>.
          </Empty>
        )}
      </main>

      {open && "card" in open && <CardSheet productId={open.card} onClose={close} />}
      {open && "item" in open && <ItemSheet itemKey={open.item} onClose={close} />}
    </SheetContext.Provider>
  );
}

function SearchBox({ initial }: { initial: string }) {
  const [text, setText] = useState(initial);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const onSearch = () => window.location.hash.startsWith("#/search");
  // Results follow what is typed: after a short pause from another page, straight away once on the search page.
  const run = (value: string) => {
    clearTimeout(timer.current);
    const t = value.trim();
    if (t.length >= 2) go(`/search?q=${encodeURIComponent(t)}`, onSearch());
    else if (onSearch()) go("/search", true);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  const left = initial === "";
  useEffect(() => {
    if (left && !onSearch()) setText(""); // leaving the search page empties the box
  }, [left]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(text);
  };
  return (
    <form className="searchbox" role="search" onSubmit={submit}>
      <Icon name="search" size={18} />
      <input
        type="search"
        aria-label="Search cards"
        placeholder="Search cards, e.g. Umbreon"
        value={text}
        onChange={(e) => {
          const value = e.target.value;
          setText(value);
          clearTimeout(timer.current);
          if (onSearch()) run(value);
          else if (value.trim().length >= 2) timer.current = setTimeout(() => run(value), 450);
        }}
      />
    </form>
  );
}
