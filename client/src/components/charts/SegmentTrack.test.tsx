import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { BudgetBar } from '@/components/charts/BudgetBar';

it('writes each share in brackets and shows a pop-up for the part under the mouse', async () => {
  const { container } = render(
    <BudgetBar currency="INR" total="1000000" allocated="200000" released="49000" />,
  );
  expect(screen.getByText('(4.9%)')).toBeInTheDocument();
  expect(screen.getByText('(15.1%)')).toBeInTheDocument();
  expect(screen.getByText('₹10,00,000')).toBeInTheDocument();

  const [released, held] = container.querySelectorAll('[aria-hidden="true"] > [data-bar]');
  fireEvent.pointerEnter(released);
  expect((await screen.findAllByText('Released • 4.9%')).length).toBeGreaterThan(0);

  fireEvent.pointerLeave(released);
  fireEvent.pointerEnter(held);
  expect((await screen.findAllByText('Allocated, not released • 15.1%')).length).toBeGreaterThan(0);
  expect(screen.queryByText('Released • 4.9%')).not.toBeInTheDocument();

  fireEvent.pointerLeave(held);
  expect(screen.queryByText('Allocated, not released • 15.1%')).not.toBeInTheDocument();
});
