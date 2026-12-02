import { deepStrictEqual, match, ok, strictEqual, throws } from "node:assert/strict";
import { suite, test } from 'node:test';
import { parse_to_dom } from "../src/index.js";

/**
 * Reduce a Goonode tree to the fields worth asserting on:
 * drops the circular `parents` link and the full acorn AST,
 * keeping only the expression's top-level node type.
 */
function shape(node) {
    const result = { type: node.type };
    if ('text' in node) result.text = node.text;
    if (node.range) result.range = node.range;
    if (node.expression) result.expression = node.expression.type;
    if (node.contents) result.contents = node.contents.map(shape);
    return result;
}

suite('parse_to_dom(template)', () => {
    suite('Document structure', () => {
        test('the root node wraps everything', () => {
            const dom = parse_to_dom('plain text');
            strictEqual(dom.type, 'root');
            strictEqual(dom.text, '');
            deepStrictEqual(dom.contents.map(shape), [
                { type: 'raw', text: 'plain text', range: [0, 0, 10, 10], contents: [] },
            ]);
        });
        test('empty template gives an empty root', () => {
            deepStrictEqual(shape(parse_to_dom('')), { type: 'root', text: '', contents: [] });
        });
        test('raw text and expressions alternate, with ranges', () => {
            // range: [range_left, content_left, content_right, range_right]
            deepStrictEqual(shape(parse_to_dom('a{{x}}b')).contents.slice(0, 2), [
                { type: 'raw', text: 'a', range: [0, 0, 1, 1], contents: [] },
                { type: 'expression', text: 'x', range: [1, 3, 4, 6], expression: 'Identifier', contents: [] },
            ]);
        });
        test('a template starting with {{ gets a leading empty raw node', () => {
            deepStrictEqual(shape(parse_to_dom('{{x}}')).contents, [
                { type: 'raw', text: '', range: [0, 0, 0, 0], contents: [] },
                { type: 'expression', text: 'x', range: [0, 2, 3, 5], expression: 'Identifier', contents: [] },
            ]);
        });
        test('expression text is trimmed', () => {
            const [, node] = parse_to_dom('{{  a + b  }}').contents;
            strictEqual(node.text, 'a + b');
            strictEqual(node.expression.type, 'BinaryExpression');
        });
        test('comments and empty {{ }} produce no node', () => {
            deepStrictEqual(shape(parse_to_dom('x{{// note}}y{{ }}z')).contents, [
                { type: 'raw', text: 'x', range: [0, 0, 1, 1], contents: [] },
                { type: 'raw', text: 'y', range: [12, 12, 13, 13], contents: [] },
                { type: 'raw', text: 'z', range: [18, 18, 19, 19], contents: [] },
            ]);
        });
        test('child nodes link back to their parent', () => {
            const dom = parse_to_dom('{{for v in list}}{{if v}}{{endif}}{{endfor}}');
            const for_node = dom.contents[1];
            strictEqual(for_node.parents, dom);
            const ifs = for_node.contents[1];
            strictEqual(ifs.parents, for_node);
            strictEqual(ifs.contents[0].parents, ifs);
        });
        test('the trailing raw node carries a range like the others', () => {
            const nodes = parse_to_dom('a{{x}}b').contents;
            deepStrictEqual(nodes[2].range, [6, 6, 7, 7]);
        });
    });

    suite('{{if}} blocks', () => {
        test('if / elseif / else are siblings inside one ifs node', () => {
            deepStrictEqual(shape(parse_to_dom('{{if a}}A{{elseif b}}B{{else}}C{{endif}}')).contents, [
                { type: 'raw', text: '', range: [0, 0, 0, 0], contents: [] },
                {
                    type: 'ifs', text: 'a', range: [0, 2, 6, 8], contents: [
                        {
                            type: 'if', expression: 'Identifier', contents: [
                                { type: 'raw', text: 'A', range: [8, 8, 9, 9], contents: [] },
                            ]
                        },
                        {
                            type: 'elseif', text: 'b', range: [9, 11, 19, 21], expression: 'Identifier', contents: [
                                { type: 'raw', text: 'B', range: [21, 21, 22, 22], contents: [] },
                            ]
                        },
                        {
                            type: 'else', text: '', range: [22, 24, 28, 30], contents: [
                                { type: 'raw', text: 'C', range: [30, 30, 31, 31], contents: [] },
                            ]
                        },
                    ]
                },
            ]);
        });
        test('nested if inside for', () => {
            const dom = parse_to_dom('{{for v in l}}{{if v}}{{v}}{{endif}}{{endfor}}');
            const for_node = dom.contents[1];
            strictEqual(for_node.type, 'for');
            const ifs = for_node.contents.find(n => n.type === 'ifs');
            ok(ifs);
            strictEqual(ifs.contents[0].contents.find(n => n.type === 'expression').text, 'v');
        });
    });

    suite('{{for}} blocks', () => {
        test('for value in list', () => {
            const [, for_node] = parse_to_dom('{{for v in list}}{{v}}{{endfor}}').contents;
            strictEqual(for_node.type, 'for');
            strictEqual(for_node.text, 'v in list');
            strictEqual(for_node.expression.type, 'BinaryExpression');
            strictEqual(for_node.expression.operator, 'in');
            strictEqual(for_node.expression.left.name, 'v');
            strictEqual(for_node.expression.right.name, 'list');
            deepStrictEqual(for_node.contents.map(shape), [
                { type: 'raw', text: '', range: [17, 17, 17, 17], contents: [] },
                { type: 'expression', text: 'v', range: [17, 19, 20, 22], expression: 'Identifier', contents: [] },
                { type: 'raw', text: '', range: [22, 22, 22, 22], contents: [] },
            ]);
        });
        test('for key, value in obj turns the left side into a pair', () => {
            const [, for_node] = parse_to_dom('{{for k, v in obj}}{{k}}{{endfor}}').contents;
            strictEqual(for_node.text, 'k, v in obj');
            const { left, right } = for_node.expression;
            strictEqual(left.type, 'ArrayExpression');
            deepStrictEqual(left.map(id => id.name), ['k', 'v']);
            strictEqual(right.name, 'obj');
        });
    });

    suite('Extended delimiters', () => {
        test('\\n _{{ takes the preceding line break and indent into the range', () => {
            const [raw, expr] = parse_to_dom('a\n  _{{x}}').contents;
            deepStrictEqual(shape(raw), { type: 'raw', text: 'a', range: [0, 0, 1, 1], contents: [] });
            deepStrictEqual(expr.range, [1, 7, 8, 10]);
        });
        test('{{_ takes the preceding spaces and tabs into the range', () => {
            const [raw, expr] = parse_to_dom('a \t{{_x}}').contents;
            strictEqual(raw.text, 'a');
            deepStrictEqual(expr.range, [1, 6, 7, 9]);
        });
        test('_}} takes the following spaces and tabs into the range', () => {
            const [, expr, raw] = parse_to_dom('{{x_}} \tb').contents;
            deepStrictEqual(expr.range, [0, 2, 3, 8]);
            strictEqual(raw.text, 'b');
        });
        test('}}_ takes the following blank lines into the range', () => {
            const [, expr, raw] = parse_to_dom('{{x}}_\n  \nb').contents;
            deepStrictEqual(expr.range, [0, 2, 3, 10]);
            strictEqual(raw.text, 'b');
        });
    });

    suite('Directive keywords', () => {
        test('identifiers that start with a keyword are plain expressions', () => {
            for (const name of ['format', 'iffy', 'elsewhere', 'endifx', 'forecast', 'endforce']) {
                const [, node] = parse_to_dom(`{{${name}}}`).contents;
                strictEqual(node.type, 'expression', name);
                strictEqual(node.text, name);
            }
        });
        test('a keyword followed by a line break is still a directive', () => {
            const [, ifs] = parse_to_dom('{{if\na}}A{{endif}}').contents;
            strictEqual(ifs.type, 'ifs');
            strictEqual(ifs.text, 'a');
        });
    });

    suite('Syntax errors', () => {
        test('unclosed {{for}}', () => {
            throws(() => parse_to_dom('{{for v in l}}x'), { name: 'SyntaxError', message: 'for tag mismatch' });
        });
        test('unclosed {{if}}', () => {
            throws(() => parse_to_dom('{{if a}}x'), { name: 'SyntaxError', message: 'if tag mismatch' });
        });
        test('{{endif}} without {{if}}', () => {
            throws(() => parse_to_dom('{{endif}}'), { name: 'SyntaxError', message: 'wrong pair of IF!' });
            throws(() => parse_to_dom('{{for v in l}}{{endif}}'), { name: 'SyntaxError', message: 'wrong pair of IF!' });
        });
        test('{{else}} / {{elseif}} without {{if}}', () => {
            throws(() => parse_to_dom('{{else}}'), { name: 'SyntaxError', message: 'wrong pair of IF!' });
            throws(() => parse_to_dom('{{elseif a}}'), { name: 'SyntaxError', message: 'wrong pair of IF!' });
        });
        test('{{endfor}} without {{for}}', () => {
            throws(() => parse_to_dom('{{endfor}}'), { name: 'SyntaxError', message: 'wrong pair of FOR!' });
            throws(() => parse_to_dom('{{if a}}{{endfor}}'), { name: 'SyntaxError', message: 'wrong pair of FOR!' });
        });
        test('directive missing its expression', () => {
            throws(() => parse_to_dom('{{if}}{{endif}}'), { message: 'if expression syntax error!' });
            throws(() => parse_to_dom('{{if a}}{{elseif}}{{endif}}'), { message: 'elseif expression syntax error!' });
            throws(() => parse_to_dom('{{for}}{{endfor}}'), { message: 'for expression syntax error!' });
        });
        test('closing directive with an expression attached', () => {
            throws(() => parse_to_dom('{{if 1}}{{else 2}}{{endif}}'), { message: 'else syntax error!' });
            throws(() => parse_to_dom('{{if 1}}{{endif 2}}'), { message: 'endif syntax error!' });
            throws(() => parse_to_dom('{{for v in l}}{{endfor 2}}'), { message: 'endfor syntax error!' });
        });
        test('malformed for expression', () => {
            throws(() => parse_to_dom('{{for a, b, c in l}}{{endfor}}'), { message: 'for expression syntax error' });
            throws(() => parse_to_dom('{{for a.b, c in l}}{{endfor}}'), { message: 'for expression syntax error' });
        });
        test('for head must be `name in source`', () => {
            // operators other than `in`
            throws(() => parse_to_dom('{{for a < b}}{{endfor}}'), { message: 'for expression syntax error' });
            throws(() => parse_to_dom('{{for a + b}}{{endfor}}'), { message: 'for expression syntax error' });
            // a left side that is not a plain name
            throws(() => parse_to_dom('{{for a + 1 in b}}{{endfor}}'), { message: 'for expression syntax error' });
            throws(() => parse_to_dom('{{for a.b in l}}{{endfor}}'), { message: 'for expression syntax error' });
            throws(() => parse_to_dom('{{for "a" in l}}{{endfor}}'), { message: 'for expression syntax error' });
        });
        test('a malformed for head is rejected even when it is never rendered', () => {
            throws(() => parse_to_dom('{{if false}}{{for a < b}}{{endfor}}{{endif}}'), { message: 'for expression syntax error' });
        });
        test('expression outside the allowed subset', () => {
            throws(() => parse_to_dom('{{a ** b}}'), { message: 'expression syntax error' });
            throws(() => parse_to_dom('{{f = x => x}}'), { message: 'expression syntax error' });
            throws(() => parse_to_dom('{{a; b}}'), { message: 'expression syntax error' });
        });
        test('unpaired {{ or }}', () => {
            throws(() => parse_to_dom('abc {{name'), { message: /^wrong pair of replacement/ });
            throws(() => parse_to_dom('a }} b'), { message: /^wrong pair of replacement/ });
            // the inner {{ is read as part of the expression "a {{b", so acorn rejects it first
            throws(() => parse_to_dom('{{a {{b}}'), SyntaxError);
        });
        test('unpaired-delimiter message reports the position and the offending text', () => {
            const cases = [
                // [template, position within the quoted text, quoted text]
                ['abc {{name', 0, '{{name'],          // {{ never closed
                ['a }} b', 2, 'a }}'],                // }} with no {{ at all
                ['r31 }}{{name}} r32', 4, 'r31 }}'],  // stray }} before a {{
                ['r41: {{name}}r42 }} r43', 4, 'r42 }}'], // stray }} after the last pair
            ];
            for (const [template, position, text] of cases) {
                throws(() => parse_to_dom(template), error => {
                    match(error.message, new RegExp(`位置: ${position}\\n`), template);
                    ok(error.message.endsWith(`内容: ${text}`), template);
                    return true;
                });
            }
        });
    });
});
