import type { Metadata } from 'next';
import { LegalPage } from '@/components/LegalPage';

export const metadata: Metadata = { title: 'Terms of service' };

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of service"
      sections={[
        [
          'Using the service',
          'You must give accurate account details, keep your password safe and follow the law.',
        ],
        [
          'Your content',
          'You keep ownership of what you create. You allow us to store and process it only to provide the service.',
        ],
        [
          'Acceptable use',
          'Do not upload unlawful or harmful material, attack the service, access data that is not yours or use automated requests to abuse it.',
        ],
        ['AI output', 'AI results can be wrong or incomplete. Check them before relying on them.'],
        [
          'Availability and changes',
          'The service is provided as is. It may change or be unavailable, so keep copies of important work. We may update these terms and will change the date above.',
        ],
        [
          'Ending your account',
          'You may stop at any time. We may suspend accounts that break these terms.',
        ],
      ]}
    />
  );
}
