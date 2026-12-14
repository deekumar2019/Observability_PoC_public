import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { JsonTree } from '@/components/json-tree';

describe('JsonTree', () => {
  it('starts collapsed with an item count and expands one level at a time', () => {
    render(<JsonTree label="Raw JSON" text={'{"a":1,"b":{"c":"x","d":[true,null]}}'} />);
    const root = screen.getByRole('button', { name: 'Raw JSON' });
    expect(root).toHaveTextContent('{ }');
    expect(root).toHaveTextContent('// 2 items');
    expect(screen.queryByText('"a"')).not.toBeInTheDocument();
    fireEvent.click(root);
    expect(screen.getByText('"a"')).toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.queryByText('"c"')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'b object, 2 items' }));
    expect(screen.getByText('"x"')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'd array, 2 items' }));
    expect(screen.getByText('true')).toBeInTheDocument();
    expect(screen.getByText('null')).toBeInTheDocument();
    fireEvent.click(root);
    expect(screen.queryByText('"a"')).not.toBeInTheDocument();
  });

  it('colors keys, strings, numbers, booleans and null differently', () => {
    render(<JsonTree label="Raw JSON" text={'{"s":"v","n":2,"b":false,"z":null}'} />);
    fireEvent.click(screen.getByRole('button', { name: 'Raw JSON' }));
    const style = (text: string) => screen.getByText(text).getAttribute('style');
    const colors = new Set([style('"v"'), style('2'), style('false'), style('null')]);
    expect(colors.size).toBe(4);
    expect(screen.getByText('"s"')).toHaveStyle({ color: 'rgb(79, 157, 255)' });
  });

  it('uses singular wording for one item and shows text that is not JSON as is', () => {
    const { unmount } = render(<JsonTree label="Raw JSON" text={'{"only":1}'} />);
    expect(screen.getByRole('button', { name: 'Raw JSON' })).toHaveTextContent('// 1 item');
    unmount();
    render(<JsonTree label="Raw JSON" text={'{"cut":"tru'} />);
    expect(screen.getByText('{"cut":"tru')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
