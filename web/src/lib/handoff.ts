// Keeps files dropped on the home page so the tool page can pick them up after client navigation.
let pending: File[] = [];
export const setHandoff = (files: File[]) => { pending = files; };
export const takeHandoff = () => { const f = pending; pending = []; return f; };
