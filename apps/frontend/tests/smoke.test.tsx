import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import HomePage from '@/app/page';

describe('HomePage', () => {
  it('renders the LensVault foundation heading and architectural pillars', () => {
    render(<HomePage />);

    expect(screen.getByRole('heading', { level: 1, name: 'LensVault' })).toBeInTheDocument();
    expect(screen.getByText('Strict User Isolation')).toBeInTheDocument();
    expect(screen.getByText('Prompt Injection Defense')).toBeInTheDocument();
  });
});
