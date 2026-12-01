import { redirect } from "next/navigation";

export default async function TournamentMockDraftRedirectPage({
  params,
}: PageProps<"/tournaments/[slug]/mock-draft">) {
  const { slug } = await params;
  redirect(`/t/${slug}/mock-draft`);
}
