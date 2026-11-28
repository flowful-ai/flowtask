interface SearchableMember {
  user: { name: string | null; email: string };
}

/** Whether the member's name or email contains `query`, ignoring case. */
export function matchesMember(member: SearchableMember, query: string): boolean {
  const q = query.toLowerCase();
  return (
    (member.user.name ?? '').toLowerCase().includes(q) ||
    member.user.email.toLowerCase().includes(q)
  );
}
