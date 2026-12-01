export function readCharactersAtCheckpoint(paragraph, checkpoint) {
  const length = (checkpoint.readEnd ?? checkpoint.offset) - paragraph.offset;
  if (!Number.isInteger(length) || length <= 0 || length > paragraph.text.length) return 0;
  const text = paragraph.text.slice(0, length).replace(/[\uD800-\uDBFF]$/, '');
  return [...text].length;
}

function textElement(parent, tag, value) {
  const element = document.createElement(tag);
  element.textContent = value;
  parent.append(element);
  return element;
}

export function showRecallQuestion(container, { question, answer, onSelect, step, total, blocks }) {
  const progress = document.createElement('div');
  progress.className = 'reading-recall-progress';
  // The dialog heading already announces the current question number.
  progress.setAttribute('aria-hidden', 'true');
  for (let index = 0; index < total; index++) {
    const segment = document.createElement('span');
    segment.classList.toggle('is-reached', index < step);
    progress.append(segment);
  }
  container.append(progress);

  const options = document.createElement('fieldset');
  options.className = 'reading-recall-options';
  container.append(options);
  textElement(options, 'legend', question.question);
  question.options.forEach((option, index) => {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'reading-recall-answer';
    input.value = String(index);
    input.checked = answer === index;
    input.disabled = answer !== undefined;
    input.onchange = () => onSelect(index);
    label.append(input);
    textElement(label, 'span', option);
    options.append(label);
  });
  if (answer === undefined) return;
  const feedback = document.createElement('section');
  feedback.className = 'reading-recall-feedback';
  feedback.tabIndex = -1;
  container.append(feedback);
  textElement(feedback, 'h4', answer === question.correctIndex ? '回答正确' : '这次答错了');
  textElement(feedback, 'p', `正确答案：${question.options[question.correctIndex]}`);
  textElement(feedback, 'p', question.explanation);
  for (const evidence of question.evidence) {
    const block = blocks?.[evidence.paragraph];
    const location = readingPositionLabel(block?.id === evidence.blockId ? block : undefined, evidence.paragraph);
    textElement(feedback, 'h5', `原文 · ${location}`);
    textElement(feedback, 'blockquote', evidence.quote).className = 'reading-excerpt';
  }
  return feedback;
}
import { readingPositionLabel } from './readingAnchors.js';
