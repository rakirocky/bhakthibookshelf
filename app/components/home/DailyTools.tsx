import Link from "next/link";

import { getT } from "../../lib/i18n/server";

/** Home page shortcuts to the daily-devotion tools. */
export default async function DailyTools() {
  const t = await getT();
  const tools = [
    { href: "/panchanga", icon: "🗓️", title: t("panchanga.title"), sub: t("daily.panchangaSub") },
    { href: "/japa", icon: "📿", title: t("japa.title"), sub: t("daily.japaSub") },
    { href: "/vows", icon: "🪔", title: t("vows.title"), sub: t("daily.vowsSub") },
    { href: "/gift", icon: "🎁", title: t("gift.title"), sub: t("daily.giftSub"), webOnly: true },
  ];
  return (
    <nav className="daily-tools" aria-label={t("daily.title")}>
      {tools.map((tool) => (
        <Link key={tool.href} href={tool.href} data-no-native={tool.webOnly || undefined}>
          <span aria-hidden="true">{tool.icon}</span>
          {tool.title}
          <small>{tool.sub}</small>
        </Link>
      ))}
    </nav>
  );
}
