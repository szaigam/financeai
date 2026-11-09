import { redirect } from 'next/navigation';

/** Sign-in has one page, the one that handles two-step verification and single sign-on. */
export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { expired } = await searchParams;
  redirect(expired ? '/sign-in?expired=1' : '/sign-in');
}
