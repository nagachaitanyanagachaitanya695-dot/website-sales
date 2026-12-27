export const mkdirSync = () => {}; export const existsSync = () => false;
export const join = (...p) => p.join('/'); export const dirname = (p) => p; export const normalize = (p) => p; export const extname = () => ''; export const sep = '/';
export default { mkdirSync, existsSync, join, dirname, normalize, extname, sep };
