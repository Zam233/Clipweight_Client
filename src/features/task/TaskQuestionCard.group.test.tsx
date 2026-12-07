// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TaskQuestionCard } from './TaskQuestionCard';

describe('TaskQuestionCard QuestionGroup & multi_select (M3-FE-1)', () => {
  it('submits batch answers for a multi-question QuestionGroup', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <TaskQuestionCard
        onSubmit={onSubmit}
        questions={[
          {
            question_id: 'q_group_1',
            question: '开局偏好确认',
            questions: [
              {
                id: 'voice',
                question: '人声方式？',
                options: [
                  { id: 'keep', label: '保留原声' },
                  { id: 'dub', label: 'AI 配音' },
                ],
                multi_select: false,
              },
              {
                id: 'visual',
                question: '视觉风格？',
                options: [
                  { id: 'mg', label: '信息图' },
                  { id: 'meme', label: '梗图' },
                ],
                multi_select: true,
              },
            ],
          },
        ]}
      />,
    );

    expect(screen.getByTestId('question-group-form')).toBeTruthy();
    fireEvent.click(screen.getByText('保留原声'));
    fireEvent.click(screen.getByText(/信息图/));
    fireEvent.click(screen.getByText(/梗图/));
    fireEvent.click(screen.getByTestId('question-group-submit'));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      questionId: 'q_group_1',
      answers: { voice: ['keep'], visual: ['mg', 'meme'] },
    });
  });
});
