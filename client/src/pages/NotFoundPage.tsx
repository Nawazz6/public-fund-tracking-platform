import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/shared/EmptyState';
import { Button } from '@/components/ui/button';

export function NotFoundPage() {
  return (
    <div className="py-24">
      <EmptyState
        title="Page not found"
        description="The address may be mistyped, or the page may have moved."
        action={
          <Button variant="secondary" size="sm" asChild>
            <Link to="/">Go to the home page</Link>
          </Button>
        }
      />
    </div>
  );
}
