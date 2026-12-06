/** Keep GraphQL documents as strings in the browser. */
export function gql(parts: TemplateStringsArray, ...values: string[]) {
  return parts.reduce((text, part, index) => text + part + (values[index] ?? ""), "");
}
