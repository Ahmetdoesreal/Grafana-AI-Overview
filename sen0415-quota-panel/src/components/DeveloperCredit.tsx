import React from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { useStyles2 } from '@grafana/ui';
import { COURSE_LABEL, DEVELOPER_NAME } from '../constants';

const getStyles = (theme: GrafanaTheme2) => ({
  credit: css`
    font-size: ${theme.typography.bodySmall.fontSize};
    color: ${theme.colors.text.secondary};
    padding: ${theme.spacing(0.5, 1)};
    text-align: right;
  `,
});

export const DeveloperCredit: React.FC = () => {
  const styles = useStyles2(getStyles);
  return (
    <div className={styles.credit} data-testid="developer-credit">
      Developed by {DEVELOPER_NAME} · {COURSE_LABEL}
    </div>
  );
};
