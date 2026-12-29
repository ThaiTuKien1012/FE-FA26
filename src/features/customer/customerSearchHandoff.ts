// Search typed in the header of another page, applied once by the customer home.
let pending = '';

export const handOffSearch = (text: string) => { pending = text; };
export const peekSearch = () => pending;
export const clearSearch = () => { pending = ''; };
