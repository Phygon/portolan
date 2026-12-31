import { Fragment } from 'react';

export function DetailRow({
  label,
  value,
  title,
}: {
  label: string;
  value: string;
  title?: string;
}) {
  return (
    <Fragment>
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 break-words" title={title}>
        {value}
      </dd>
    </Fragment>
  );
}
