/** "201.555.0123" or "+1 201 555 0123" gives "(201) 555-0123". Null when it is not a US number with an area code. */
export function usPhone(v: string): string | null {
  const d = v.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  const m = /^([2-9]\d{2})([2-9]\d{2})(\d{4})$/.exec(d);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : null;
}
