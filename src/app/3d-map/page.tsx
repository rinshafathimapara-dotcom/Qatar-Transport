import type { Metadata } from "next";
import { qatarDateTime } from "@/services/3d-map/solar";
import QatarMap from "./qatar-map";

export const metadata: Metadata = {
  title: "Qatar 3D map · QPath",
  description: "Explore Qatar building data and estimated sunlight in Qatar local time.",
};

export const dynamic = "force-dynamic";

export default function MapPage() {
  return <QatarMap initialClock={qatarDateTime(new Date())} />;
}
