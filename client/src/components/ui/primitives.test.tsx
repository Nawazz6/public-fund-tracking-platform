import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AIDisclaimer, AI_DISCLAIMER_TEXT } from '@/components/shared/AIDisclaimer';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

describe('AIDisclaimer', () => {
  it('shows the mandatory disclaimer text exactly', () => {
    render(<AIDisclaimer />);
    expect(screen.getByRole('note')).toHaveTextContent(
      'AI risk flags indicate anomalous patterns and do not establish fraud or corruption.',
    );
    expect(AI_DISCLAIMER_TEXT).toBe(
      'AI risk flags indicate anomalous patterns and do not establish fraud or corruption.',
    );
  });
});

describe('Button', () => {
  it('is disabled and busy while loading', () => {
    const onClick = vi.fn();
    render(
      <Button isLoading onClick={onClick}>
        Save
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('calls onClick when enabled', () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Approve</Button>);
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe('Badge', () => {
  it('renders its label', () => {
    render(<Badge variant="success">Approved</Badge>);
    expect(screen.getByText('Approved')).toBeInTheDocument();
  });
});
