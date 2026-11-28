import { Box, Clapperboard, Gem, Ghost, PawPrint, User } from "lucide-react";
import type { CharacterKind } from "@pixart/ai";

export const KIND_ICONS: Record<CharacterKind, typeof User> = { humanoid: User, quadruped: PawPrint, monster: Ghost, item: Gem, obstacle: Box, scene: Clapperboard };

export function KindIcon({ kind, className }: { kind: CharacterKind | null | undefined; className?: string }) {
  const Icon = KIND_ICONS[kind ?? "humanoid"];
  return <Icon className={className} />;
}
