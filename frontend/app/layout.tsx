import { Analytics } from "@vercel/analytics/next";
import "./style.css";
export const metadata = {
  title: "[union fm]",
  description: "One continuous broadcast. Tune in anywhere, 24/7.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
