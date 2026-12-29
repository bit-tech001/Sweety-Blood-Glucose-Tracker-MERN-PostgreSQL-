import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReadingModal } from '../../src/components/ReadingModal';
import { api, ApiError } from '../../src/lib/api';
import { READING_SLOTS, type Reading } from '../../src/shared/glucose';

// Keep the real ApiError class (the component uses `err instanceof ApiError`)
// but replace the network calls with mocks.
vi.mock('../../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/lib/api')>();
  return {
    ...actual,
    api: {
      ...actual.api,
      createReading: vi.fn(),
      updateReading: vi.fn(),
    },
  };
});

const createReadingMock = vi.mocked(api.createReading);
const updateReadingMock = vi.mocked(api.updateReading);

function renderModal(
  overrides: Partial<React.ComponentProps<typeof ReadingModal>> = {}
) {
  const onSaved = vi.fn();
  const onClose = vi.fn();
  render(
    <ReadingModal
      open
      initialDate="2026-10-15"
      onClose={onClose}
      onSaved={onSaved}
      {...overrides}
    />
  );
  return { onSaved, onClose };
}

function setValue(value: string) {
  fireEvent.change(screen.getByLabelText('Glucose value (mg/dl)'), {
    target: { value },
  });
}

function setDate(value: string) {
  fireEvent.change(screen.getByLabelText('Date'), { target: { value } });
}

function submitForm() {
  fireEvent.click(screen.getByRole('button', { name: /Save reading|Save changes/ }));
}

function tomorrow(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const savedReading: Reading = {
  id: 1,
  userId: 7,
  readingDate: '2026-10-15',
  slot: 'Morning (fasting)',
  value: 112,
  notes: null,
  createdAt: '2026-10-15T08:00:00.000Z',
  updatedAt: '2026-10-15T08:00:00.000Z',
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('ReadingModal — form rendering', () => {
  it('renders date, all four time slots, and the glucose value field', () => {
    renderModal();

    expect(screen.getByRole('heading', { name: 'Add reading' })).toBeInTheDocument();
    expect(screen.getByLabelText('Date')).toBeInTheDocument();
    expect(screen.getByLabelText('Glucose value (mg/dl)')).toBeInTheDocument();
    for (const slot of READING_SLOTS) {
      expect(screen.getByRole('button', { name: slot })).toBeInTheDocument();
    }
    expect(
      screen.getByRole('button', { name: 'Morning (fasting)' })
    ).toBeInTheDocument();
  });

  it('prefills the form when editing an existing reading', () => {
    renderModal({ editingReading: savedReading });

    expect(screen.getByRole('heading', { name: 'Edit reading' })).toBeInTheDocument();
    expect(screen.getByLabelText('Date')).toHaveValue('2026-10-15');
    expect(screen.getByLabelText('Glucose value (mg/dl)')).toHaveValue('112');
    expect(
      screen.getByRole('button', { name: 'Save changes' })
    ).toBeInTheDocument();
  });
});

describe('ReadingModal — client-side validation (exact assignment messages)', () => {
  it('shows "Please enter a glucose value." when the value is empty', () => {
    renderModal();

    submitForm();

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Please enter a glucose value.'
    );
    expect(createReadingMock).not.toHaveBeenCalled();
  });

  it('shows "Value must be between 40 and 600 mg/dl." for out-of-range values', () => {
    renderModal();

    for (const bad of ['39', '601']) {
      setValue(bad);
      submitForm();
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Value must be between 40 and 600 mg/dl.'
      );
    }
    expect(createReadingMock).not.toHaveBeenCalled();
  });

  it('shows "Value must be between 40 and 600 mg/dl." for non-whole numbers', () => {
    renderModal();

    setValue('120.5');
    submitForm();

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Value must be between 40 and 600 mg/dl.'
    );
    expect(createReadingMock).not.toHaveBeenCalled();
  });

  it('shows "Date cannot be in the future." for a future date', () => {
    renderModal();

    setDate(tomorrow());
    setValue('112');
    submitForm();

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Date cannot be in the future.'
    );
    expect(createReadingMock).not.toHaveBeenCalled();
  });

  it('clears the value error as soon as the user types again', () => {
    renderModal();

    submitForm();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Please enter a glucose value.'
    );

    setValue('112');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('ReadingModal — successful submission', () => {
  it('creates a reading with the selected date, slot, and value', async () => {
    const { onSaved } = renderModal();
    createReadingMock.mockResolvedValueOnce({ reading: savedReading });

    setValue('112');
    submitForm();

    expect(await screen.findByRole('button', { name: 'Save reading' })).toBeEnabled();
    expect(createReadingMock).toHaveBeenCalledWith({
      readingDate: '2026-10-15',
      slot: 'Morning (fasting)',
      value: '112',
      notes: undefined,
    });
    expect(onSaved).toHaveBeenCalledWith(savedReading);
  });

  it('sends the slot the user selected', async () => {
    renderModal();
    createReadingMock.mockResolvedValueOnce({
      reading: { ...savedReading, slot: 'After lunch' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'After lunch' }));
    setValue('145');
    submitForm();

    await vi.waitFor(() => {
      expect(createReadingMock).toHaveBeenCalledWith(
        expect.objectContaining({ slot: 'After lunch', value: '145' })
      );
    });
  });

  it('updates instead of creating when editing', async () => {
    const { onSaved } = renderModal({ editingReading: savedReading });
    updateReadingMock.mockResolvedValueOnce({
      reading: { ...savedReading, value: 130 },
    });

    setValue('130');
    submitForm();

    await vi.waitFor(() => {
      expect(updateReadingMock).toHaveBeenCalledWith(
        savedReading.id,
        expect.objectContaining({ value: '130' })
      );
    });
    expect(createReadingMock).not.toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalledWith(
      expect.objectContaining({ value: 130 })
    );
  });
});

describe('ReadingModal — server-side validation errors shown in the UI', () => {
  it('shows the duplicate slot error returned by the API', async () => {
    const message = 'You already have an After lunch reading for this date.';
    renderModal();
    createReadingMock.mockRejectedValueOnce(
      new ApiError(message, 409, { slot: message })
    );

    fireEvent.click(screen.getByRole('button', { name: 'After lunch' }));
    setValue('150');
    submitForm();

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('shows the max-4-per-day error returned by the API', async () => {
    const message = 'You can add only 4 readings per day.';
    renderModal();
    createReadingMock.mockRejectedValueOnce(
      new ApiError(message, 409, { general: message })
    );

    setValue('150');
    submitForm();

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('shows a generic message when the API fails without field errors', async () => {
    renderModal();
    createReadingMock.mockRejectedValueOnce(
      new ApiError('Unable to save reading right now.', 500)
    );

    setValue('150');
    submitForm();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to save reading right now.'
    );
  });
});
