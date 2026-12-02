import { AppLink } from "./AppLink";
import { Artwork, type ArtKind } from "./Artwork";

/** The best of a period: large art, what it is, its name and one line of figures. Home's week and a recap's lead. */
export function BestTile({ to, label, name, detail, art }: { to: string; label: string; name: string; detail: string; art: { src: string | null; kind: ArtKind } }) {
  return (
    <AppLink to={to} className="-m-2 flex min-w-0 items-center gap-3 rounded-lg p-2 transition-colors duration-150 hover:bg-fill">
      <Artwork src={art.src} kind={art.kind} box={64} className="phone:size-14" />
      <span className="flex min-w-0 flex-col">
        <span className="text-caption text-secondary">{label}</span>
        <span className="line-clamp-2 font-medium text-primary [overflow-wrap:anywhere]">{name}</span>
        <span className="truncate text-caption text-secondary tabular">{detail}</span>
      </span>
    </AppLink>
  );
}
