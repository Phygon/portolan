import { Fragment } from 'react';

export function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <Fragment>
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 break-words">{value}</dd>
    </Fragment>
  );
}
