// @vitest-environment jsdom
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { parsePptx, slideXmlToMarkedLines } from '../src/lib/import/pptx';

const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function paragraph(text: string): string {
  return `<a:p><a:r><a:t>${text}</a:t></a:r></a:p>`;
}

function slide(parts: string[]): string {
  return `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="${A}" xmlns:r="${R}"><p:cSld><p:spTree>${parts.join('')}</p:spTree></p:cSld></p:sld>`;
}

const imageParagraph = `<a:p><a:r><a:t>如图，求阴影面积。</a:t></a:r></a:p><p:pic><p:blipFill><a:blip r:embed="rId2"/></p:blipFill></p:pic>`;
const rels = `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/></Relationships>`;

async function makePptx(): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file('ppt/slides/slide1.xml', slide([paragraph('一、单选题'), paragraph('1. 极限的定义中，以下哪项正确？'), paragraph('A. 选项甲'), paragraph('B. 选项乙'), paragraph('C. 选项丙'), paragraph('D. 选项丁'), paragraph('答案：B')]));
  zip.file('ppt/slides/slide2.xml', slide([imageParagraph, paragraph('答案：6')]));
  zip.file('ppt/slides/slide10.xml', slide([paragraph('1. 以下哪些是偶数？'), paragraph('A. 2'), paragraph('B. 3'), paragraph('C. 4'), paragraph('D. 5'), paragraph('答案：AC')]));
  zip.file('ppt/slides/_rels/slide2.xml.rels', rels);
  zip.file('ppt/media/image1.png', 'iVBORw0KGgo=', { base64: true });
  return (await zip.generateAsync({ type: 'arraybuffer' })) as ArrayBuffer;
}

describe('PowerPoint import', () => {
  it('turns slide XML paragraphs and embedded images into marked lines', () => {
    const { lines, images } = slideXmlToMarkedLines(slide([imageParagraph]), new Map([['rId2', 'data:image/png;base64,AAAA']]));
    expect(lines).toEqual(['如图，求阴影面积。', '[[FSIMAGE:0]]']);
    expect(images).toEqual(['data:image/png;base64,AAAA']);
  });

  it('reads slides in numeric order and preserves image-only question content', async () => {
    const rows = await parsePptx(await makePptx(), '期末复习.pptx');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ type: 'single', answer: ['B'], typeWasGuessed: false });
    expect(rows[1]).toMatchObject({ type: 'blank', answer: ['6'], stem: '如图，求阴影面积。' });
    expect(rows[1].images).toEqual(['data:image/png;base64,iVBORw0KGgo=']);
    expect(rows[2]).toMatchObject({ type: 'multiple', answer: ['A', 'C'] });
  });
});
