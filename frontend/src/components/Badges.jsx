import { PRIORITY_LABELS, STATUS_LABELS, typeIcon, typeLabel } from "../lib/constants";

export const StatusBadge = ({ status }) => <span className={`badge st-${status}`}>{STATUS_LABELS[status] ?? status}</span>;

export const PriorityBadge = ({ priority }) => (
  <span className={`badge pr-${priority}`}>{PRIORITY_LABELS[priority] ?? priority}</span>
);

export const TypeTag = ({ type }) => (
  <span className="type-tag">
    <span aria-hidden>{typeIcon(type)}</span> {typeLabel(type)}
  </span>
);
