import { notFound } from "next/navigation";
import { DesignCatalog } from "./design-catalog";

export const metadata = {
  title: "Design System & Component Catalog (Dev Only)",
};

export default function DesignPage() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  return <DesignCatalog />;
}
