import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from './App';

describe('App Phase 0 Shell', () => {
  it('renders platform heading', () => {
    render(<App />);
    expect(
      screen.getByRole('heading', {
        name: /Public Fund Tracking & Anomaly Detection Platform/i,
      }),
    ).toBeInTheDocument();
  });
});
