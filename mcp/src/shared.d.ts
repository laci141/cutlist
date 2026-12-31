// The web app's libraries are plain UMD scripts without types.
declare module "*/src/lib.js" {
  const api: any;
  export default api;
}
declare module "*/src/version.js" {
  const api: { VERSION: string };
  export default api;
}
