import ShareShloka from "../home/ShareShloka";

/** WhatsApp share of the day's panchanga summary (website only). */
export default function SharePanchanga({ text, label }: { text: string; label: string }) {
  return <ShareShloka text={text} label={label} kind="panchanga" className="panchanga-card__share" />;
}
