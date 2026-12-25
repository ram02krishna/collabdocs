import type { Metadata } from 'next';
import { LegalPage } from '@/components/LegalPage';
import { SITE } from '@/lib/site';

export const metadata: Metadata = { title: 'Privacy policy' };

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy policy"
      sections={[
        [
          'What we collect',
          'Your name, email address and a hashed password, or your Google profile details if you sign in with Google. We store the documents, canvases, comments and images you add.',
        ],
        [
          'How we use it',
          'To run the service: signing you in, syncing your work, sharing it with people you choose and sending account emails. We do not sell your data.',
        ],
        [
          'AI features',
          `When you use AI features, the relevant text or PDF is processed by Google through its Gemini API. Documents are also processed to build the search index used by Ask. ${SITE.aiPaidTier ? 'Google does not use this content to improve its products.' : 'Google may use this content to improve its products, so do not add confidential information.'}`,
        ],
        [
          'Other providers',
          'Our email provider sends verification and reset messages. Hosting and storage providers hold the data needed to run the service.',
        ],
        [
          'Cookies and browser storage',
          'We use sign-in cookies and browser storage for your theme and offline editing. We do not use advertising cookies.',
        ],
        [
          'Keeping and deleting data',
          'Items in Trash remain until you delete them permanently. To delete your account and its data, email us.',
        ],
        [
          'Your choices',
          'You can ask for a copy of your data, a correction or deletion by emailing us.',
        ],
      ]}
    />
  );
}
