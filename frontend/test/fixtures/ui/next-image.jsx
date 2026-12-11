import React from 'react';
export default function Image({ priority, ...props }) {
  // Keep this test double as a native element; the real image loader is outside this DOM test.
  return React.createElement('img', { ...props, 'data-priority': priority ? 'true' : undefined });
}
