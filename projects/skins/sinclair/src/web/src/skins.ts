export const skins = [
  ["", "Default", "Cinema Dark with your server accent and standard spacing."],
  ["abyss", "Abyss", "Full-width desktop Home with floating navigation and a menu drawer."],
  ["sinclair", "Sinclair", "Full-width desktop Home with theatrical lettering and four spell icons."],
] as const;

export function skinId(raw: unknown) {
  return skins.find(([id]) => id === raw)?.[0] ?? "";
}
