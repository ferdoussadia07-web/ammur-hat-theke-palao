import GameClient from "@/components/GameClient";
import { banglaFont } from "@/lib/font";

export default function Home() {
  return <GameClient fontFamily={banglaFont.style.fontFamily} />;
}
