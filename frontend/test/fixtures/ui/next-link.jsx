import React from 'react';
export default function Link({ onClick, ...props }) {
  return <a {...props} onClick={event => { event.preventDefault(); onClick?.(event); }} />;
}
