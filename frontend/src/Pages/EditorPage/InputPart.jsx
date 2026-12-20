import React, { useEffect, useRef } from 'react';
import Codemirror from 'codemirror';
import { CodemirrorBinding } from 'y-codemirror';
import 'codemirror/lib/codemirror.css';
import 'codemirror/theme/dracula.css';
import 'codemirror/mode/javascript/javascript';
import 'codemirror/addon/edit/closetag';
import 'codemirror/addon/edit/closebrackets';
import 'codemirror/mode/xml/xml';
import 'codemirror/mode/css/css';

const InputPart = ({
    doc,
    awareness,
    onHtmlCodeChange,
    onCssCodeChange,
    onJsCodeChange,
}) => {
    const htmlTextArea = useRef(null);
    const cssTextArea = useRef(null);
    const jsTextArea = useRef(null);
    const onHtmlCodeChangeRef = useRef(onHtmlCodeChange);
    const onCssCodeChangeRef = useRef(onCssCodeChange);
    const onJsCodeChangeRef = useRef(onJsCodeChange);
    onHtmlCodeChangeRef.current = onHtmlCodeChange;
    onCssCodeChangeRef.current = onCssCodeChange;
    onJsCodeChangeRef.current = onJsCodeChange;

    useEffect(() => {
        const editorOptions = {
            theme: 'dracula',
            autoCloseBrackets: true,
            lineNumbers: true,
        };
        const htmlEditor = Codemirror.fromTextArea(htmlTextArea.current, {
            ...editorOptions,
            mode: { name: 'xml' },
            autoCloseTags: true,
        });
        const cssEditor = Codemirror.fromTextArea(cssTextArea.current, {
            ...editorOptions,
            mode: { name: 'css' },
        });
        const jsEditor = Codemirror.fromTextArea(jsTextArea.current, {
            ...editorOptions,
            mode: { name: 'javascript' },
        });

        const htmlText = doc.getText('html');
        const cssText = doc.getText('css');
        const jsText = doc.getText('javascript');
        const handleHtmlTextChange = () => onHtmlCodeChangeRef.current(htmlText.toString());
        const handleCssTextChange = () => onCssCodeChangeRef.current(cssText.toString());
        const handleJsTextChange = () => onJsCodeChangeRef.current(jsText.toString());
        htmlText.observe(handleHtmlTextChange);
        cssText.observe(handleCssTextChange);
        jsText.observe(handleJsTextChange);

        const bindings = [
            new CodemirrorBinding(htmlText, htmlEditor, awareness),
            new CodemirrorBinding(cssText, cssEditor, awareness),
            new CodemirrorBinding(jsText, jsEditor, awareness),
        ];
        handleHtmlTextChange();
        handleCssTextChange();
        handleJsTextChange();

        return () => {
            htmlText.unobserve(handleHtmlTextChange);
            cssText.unobserve(handleCssTextChange);
            jsText.unobserve(handleJsTextChange);
            bindings.forEach((binding) => binding.destroy());
            htmlEditor.toTextArea();
            cssEditor.toTextArea();
            jsEditor.toTextArea();
        };
    }, [doc, awareness]);

    return (
        <div className="editorpage-input-part">
            <div className="input-part">
                <p className="html-heading"><span className="html-logo">/</span> HTML</p>
                <textarea ref={htmlTextArea} />
            </div>
            <div className="input-part">
                <p className="css-heading"><span className="css-logo">*</span> CSS</p>
                <textarea ref={cssTextArea} />
            </div>
            <div className="input-part">
                <p className="js-heading"><span className="js-logo">( )</span> JS</p>
                <textarea ref={jsTextArea} />
            </div>
        </div>
    );
};

export default InputPart;
