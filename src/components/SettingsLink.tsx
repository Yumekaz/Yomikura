import { Link, useLocation, type LinkProps } from "react-router-dom";

// A section change must not stack a second settings screen over the first.
export function SettingsLink(props: LinkProps) {
  const location = useLocation();
  const inside = location.pathname.startsWith("/settings");
  const settingsBackdrop = inside ? location.state?.settingsBackdrop : location;
  return <Link className="yomi-text-link" {...props} replace={inside && !!settingsBackdrop} state={{ settingsBackdrop }} />;
}
