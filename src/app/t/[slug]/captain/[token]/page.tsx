import { Suspense } from "react";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

function LegacyCaptainRedirect({ slug }: { slug: string }): never {
  redirect(`/t/${slug}/captain`);
}

export default function LegacyCaptainTokenPage({
  params,
}: PageProps<"/t/[slug]/captain/[token]">) {
  return (
    <Suspense fallback={null}>
      {params.then(({ slug }) => (
        <LegacyCaptainRedirect slug={slug} />
      ))}
    </Suspense>
  );
}
