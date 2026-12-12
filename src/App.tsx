import { createContext, useCallback, useContext, useEffect, useState, type FormEvent } from "react";
import { go, useRoute, useStored } from "./lib";
import { clearError, loadMe, useMe } from "./store";
import { Icon } from "./ui";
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

  const openCard = useCallback((card: number) => setOpen({ card }), []);
  const openItem = useCallback((item: string) => setOpen({ item }), []);
  const close = useCallback(() => setOpen(null), []);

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
          <SearchBox key={section === "search" ? "s" : "x"} initial={section === "search" ? q : ""} />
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
        {section === "set" && route.path[1] && <SetPage setKey={route.path[1]} tab={route.path[2] === "cards" ? "cards" : "shop"} />}
        {section === "collection" && <Collection />}
        {section === "alerts" && <Alerts />}
        {section === "search" && <Search q={q} />}
      </main>

      {open && "card" in open && <CardSheet productId={open.card} onClose={close} />}
      {open && "item" in open && <ItemSheet itemKey={open.item} onClose={close} />}
    </SheetContext.Provider>
  );
}

function SearchBox({ initial }: { initial: string }) {
  const [text, setText] = useState(initial);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim().length >= 2) go(`/search?q=${encodeURIComponent(text.trim())}`);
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
          setText(e.target.value);
          // Results update as you type once you are on the search page.
          if (window.location.hash.startsWith("#/search") && e.target.value.trim().length >= 2) go(`/search?q=${encodeURIComponent(e.target.value.trim())}`, true);
        }}
      />
    </form>
  );
}
