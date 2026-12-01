/**
 * The letter badge of a candy element: in the badge layer (resting candies) or inside the candy
 * (moving, lifted or focused candies). Null when the candy has none.
 */
export function badgeOf(candy: Element): Element | null {
  const own = candy.querySelector('[data-testid="candy-bubble"]')
  if (own) return own
  const id = candy.getAttribute('data-task-id')
  const holder = Array.from(document.querySelectorAll('[data-badge-for]')).find((g) => g.getAttribute('data-badge-for') === id)
  return holder?.querySelector('[data-testid="candy-bubble"]') ?? null
}
