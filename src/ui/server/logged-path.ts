export function loggedPath(pathname: string): string {
  return pathname.replace(
    /^(\/api\/(?:signin\/code|github\/signin|web\/owner\/link|web\/logins))\/[^/]+(\/withdraw)?$/,
    "$1/:id$2",
  );
}
